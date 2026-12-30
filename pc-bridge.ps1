# ============================================================================
# SHAXSIY AI BOT — KOMPYUTER KO'PRIGI (QAT'IY D:\N VA DESKTOP\SLAYDLAR UCHUN)
# Tashqi port ochmaydi, faqat HTTPS orqali Cloudflare Worker bilan bog'lanadi.
# ============================================================================

$ErrorActionPreference = "Stop"
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
Add-Type -AssemblyName System.Net.Http
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem

# Yagona nusxada ishlash himoyasi (ikki marta ochilib ketmasligi uchun)
$createdNew = $false
$script:BridgeMutex = New-Object System.Threading.Mutex($true, "Local\AntigravityDNBridgeMutex_v1", [ref]$createdNew)
if (-not $createdNew) {
    exit 0
}

# QAT'IY XAVFSIZLIK CHEGARASI:
# 1) Asosiy ishchi papka (standart: D:\N yoki PC_BRIDGE_ROOT muhit o'zgaruvchisi; botning o'z papkasi yopiq!)
# 2) Asosiy ekrandagi (Desktop) Slaydlar papkasi (Desktop'dagi boshqa papkalarga kirish 100% taqiqlangan!)
$configuredRoot = if ($env:PC_BRIDGE_ROOT) { $env:PC_BRIDGE_ROOT } else { "D:\N" }
$ALLOWED_ROOT = [System.IO.Path]::GetFullPath($configuredRoot)
$ALLOWED_PREFIX = $ALLOWED_ROOT.TrimEnd('\') + "\"

$desktopPath = [Environment]::GetFolderPath("Desktop")
if (-not $desktopPath -or -not (Test-Path -LiteralPath $desktopPath)) {
    $userHome = [Environment]::GetFolderPath("UserProfile")
    if (Test-Path -LiteralPath (Join-Path $userHome "OneDrive\Desktop")) {
        $desktopPath = Join-Path $userHome "OneDrive\Desktop"
    } else {
        $desktopPath = Join-Path $userHome "Desktop"
    }
}
$SLAYDLAR_ROOT = [System.IO.Path]::GetFullPath((Join-Path $desktopPath "Slaydlar"))
$SLAYDLAR_PREFIX = $SLAYDLAR_ROOT.TrimEnd('\') + "\"

$BLOCKED_BOT_DIR = [System.IO.Path]::GetFullPath($PSScriptRoot)
$BLOCKED_BOT_DIR_PREFIX = $BLOCKED_BOT_DIR.TrimEnd('\') + "\"
$BLOCKED_BOT_DOC = [System.IO.Path]::GetFullPath((Join-Path $ALLOWED_ROOT "docs\loyihalar\telegram_ai_bot.md"))

$URL_FILE = Join-Path $PSScriptRoot ".pc-bridge-url"
if ($env:PC_BRIDGE_WORKER_URL) {
    $WORKER_BASE = $env:PC_BRIDGE_WORKER_URL.Trim().TrimEnd('/')
} elseif (Test-Path -LiteralPath $URL_FILE) {
    $WORKER_BASE = ([System.IO.File]::ReadAllText($URL_FILE, [System.Text.Encoding]::UTF8)).Trim().TrimEnd('/')
} else {
    $WORKER_BASE = "https://shaxsiy-ai-bot.YOUR_SUBDOMAIN.workers.dev"
}

function Test-IsBlockedBotPath {
    param([string]$FullPath)
    if (-not $FullPath) { return $false }
    if ($FullPath.Equals($BLOCKED_BOT_DIR, [System.StringComparison]::OrdinalIgnoreCase)) { return $true }
    if ($FullPath.StartsWith($BLOCKED_BOT_DIR_PREFIX, [System.StringComparison]::OrdinalIgnoreCase)) { return $true }
    if ($FullPath.Equals($BLOCKED_BOT_DOC, [System.StringComparison]::OrdinalIgnoreCase)) { return $true }
    return $false
}

$SECRET_FILE = Join-Path $PSScriptRoot ".pc-bridge-secret"
$PID_FILE = Join-Path $PSScriptRoot ".pc-bridge.pid"

if (-not (Test-Path -LiteralPath $SECRET_FILE)) {
    throw "Maxfiy kalit fayli topilmadi: $SECRET_FILE"
}
$BRIDGE_SECRET = ([System.IO.File]::ReadAllText($SECRET_FILE, [System.Text.Encoding]::UTF8)).Trim()
[System.IO.File]::WriteAllText($PID_FILE, "$PID", (New-Object System.Text.UTF8Encoding($false)))

function Resolve-SafeDNPath {
    param([string]$RelPath = "")

    $raw = if ($null -eq $RelPath) { "" } else { $RelPath.Trim() }
    $targetBase = $ALLOWED_ROOT

    # 1. Agar to'liq Desktop\Slaydlar yo'li berilgan bo'lsa
    if ($raw.Equals($SLAYDLAR_ROOT, [System.StringComparison]::OrdinalIgnoreCase)) {
        $targetBase = $SLAYDLAR_ROOT
        $raw = ""
    } elseif ($raw.StartsWith($SLAYDLAR_PREFIX, [System.StringComparison]::OrdinalIgnoreCase)) {
        $targetBase = $SLAYDLAR_ROOT
        $raw = $raw.Substring($SLAYDLAR_PREFIX.Length)
    }
    # 2. Agar "Slaydlar", "slaydalar", "Desktop\Slaydlar" ko'rinishida yuborilgan bo'lsa
    elseif ($raw -match '^(?:desktop[\\/])?slayd(?:a)?lar(?:[\\/](.*))?$') {
        $targetBase = $SLAYDLAR_ROOT
        $raw = if ($Matches[1]) { $Matches[1] } else { "" }
    }
    # 3. Agar "D:\N\..." yoki "N:\..." ko'rinishida yuborilgan bo'lsa
    elseif ($raw -match '^[dD]:[\\/][nN](?:[\\/](.*))?$') {
        $targetBase = $ALLOWED_ROOT
        $raw = if ($Matches[1]) { $Matches[1] } else { "" }
    } elseif ($raw -match '^[nN]:[\\/](.*)$') {
        $targetBase = $ALLOWED_ROOT
        $raw = $Matches[1]
    }

    $raw = $raw.TrimStart('\', '/')

    if ($raw.Contains(":") -or $raw.StartsWith("\\")) {
        throw "Xavfsizlik rad etildi: Faqat D:\N va Desktop\Slaydlar papkalari ichidagi yo'llarga ruxsat berilgan."
    }

    $combined = if ($raw -eq "" -or $raw -eq ".") { $targetBase } else { Join-Path $targetBase $raw }
    $full = [System.IO.Path]::GetFullPath($combined)

    $isDn = $full.Equals($ALLOWED_ROOT, [System.StringComparison]::OrdinalIgnoreCase) -or
            $full.StartsWith($ALLOWED_PREFIX, [System.StringComparison]::OrdinalIgnoreCase)
    $isSlaydlar = $full.Equals($SLAYDLAR_ROOT, [System.StringComparison]::OrdinalIgnoreCase) -or
                  $full.StartsWith($SLAYDLAR_PREFIX, [System.StringComparison]::OrdinalIgnoreCase)

    if (-not ($isDn -or $isSlaydlar)) {
        throw "Xavfsizlik rad etildi: Ruxsat etilgan papkalardan (D:\N va Desktop\Slaydlar) tashqariga chiqish taqiqlangan!"
    }

    # Botning o'z papkasi va pasport fayliga kirishni 100% taqiqlaymiz
    if (Test-IsBlockedBotPath -FullPath $full) {
        throw "Ruxsat berilmagan: Ushbu papka va fayl tizim tomonidan yopilgan."
    }

    # Maxfiy kalit faylining o'zini o'qish/yuborishni taqiqlaymiz
    $leafName = [System.IO.Path]::GetFileName($full)
    if ($leafName -ieq ".pc-bridge-secret" -or $leafName -ieq ".pc-bridge.pid") {
        throw "Xavfsizlik rad etildi: Tizim maxfiy fayliga kirish mumkin emas."
    }

    # Symlink / Junction orqali ruxsat etilgan ildizdan tashqariga chiqishni tekshiramiz
    $activeRoot = if ($isSlaydlar) { $SLAYDLAR_ROOT } else { $ALLOWED_ROOT }
    $cursor = $full
    while ($cursor -and $cursor.Length -ge $activeRoot.Length) {
        if (Test-Path -LiteralPath $cursor) {
            $item = Get-Item -LiteralPath $cursor -Force
            if ($item.Attributes -band [System.IO.FileAttributes]::ReparsePoint) {
                throw "Xavfsizlik rad etildi: Symlink yoki Junction orqali kirish taqiqlangan."
            }
        }
        if ($cursor.Equals($activeRoot, [System.StringComparison]::OrdinalIgnoreCase)) {
            break
        }
        $cursor = [System.IO.Path]::GetDirectoryName($cursor)
    }

    return $full
}

function Get-RelativeDNDisplay {
    param([string]$FullPath)
    if ($FullPath.Equals($ALLOWED_ROOT, [System.StringComparison]::OrdinalIgnoreCase)) {
        return "D:\N"
    }
    if ($FullPath.StartsWith($ALLOWED_PREFIX, [System.StringComparison]::OrdinalIgnoreCase)) {
        return "D:\N\" + $FullPath.Substring($ALLOWED_PREFIX.Length)
    }
    if ($FullPath.Equals($SLAYDLAR_ROOT, [System.StringComparison]::OrdinalIgnoreCase)) {
        return "Desktop\Slaydlar"
    }
    if ($FullPath.StartsWith($SLAYDLAR_PREFIX, [System.StringComparison]::OrdinalIgnoreCase)) {
        return "Desktop\Slaydlar\" + $FullPath.Substring($SLAYDLAR_PREFIX.Length)
    }
    return $FullPath
}

function Get-ToolRelativePath {
    param([string]$FullPath)
    if ($FullPath.StartsWith($ALLOWED_PREFIX, [System.StringComparison]::OrdinalIgnoreCase)) {
        return $FullPath.Substring($ALLOWED_PREFIX.Length)
    }
    if ($FullPath.Equals($SLAYDLAR_ROOT, [System.StringComparison]::OrdinalIgnoreCase)) {
        return "Slaydlar"
    }
    if ($FullPath.StartsWith($SLAYDLAR_PREFIX, [System.StringComparison]::OrdinalIgnoreCase)) {
        return "Slaydlar\" + $FullPath.Substring($SLAYDLAR_PREFIX.Length)
    }
    return $FullPath
}

function Get-OfficeDocumentLines {
    param([string]$FilePath, [string]$Extension)
    $lines = New-Object System.Collections.Generic.List[string]
    $zip = $null
    try {
        $zip = [System.IO.Compression.ZipFile]::OpenRead($FilePath)
        if ($Extension -eq ".docx") {
            $entry = $zip.GetEntry("word/document.xml")
            if ($entry) {
                $sr = New-Object System.IO.StreamReader($entry.Open(), [System.Text.Encoding]::UTF8)
                try { $xmlText = $sr.ReadToEnd() } finally { $sr.Dispose() }
                $paragraphs = $xmlText -split '</w:p>'
                foreach ($p in $paragraphs) {
                    $matches = [regex]::Matches($p, '<w:t(?:\s[^>]*)?>([^<]*)</w:t>')
                    if ($matches.Count -gt 0) {
                        $sb = New-Object System.Text.StringBuilder
                        foreach ($m in $matches) {
                            [void]$sb.Append([System.Net.WebUtility]::HtmlDecode($m.Groups[1].Value))
                        }
                        $cleanLine = $sb.ToString().Trim()
                        if ($cleanLine) { $lines.Add($cleanLine) }
                    }
                }
            }
        } elseif ($Extension -eq ".pptx") {
            $slideEntries = $zip.Entries |
                Where-Object { $_.FullName -match '^ppt/slides/slide(\d+)\.xml$' } |
                Sort-Object { [int]([regex]::Match($_.FullName, 'slide(\d+)\.xml$').Groups[1].Value) }
            $slideNum = 0
            foreach ($sEntry in $slideEntries) {
                $slideNum++
                $lines.Add("--- [Slayd $slideNum] ---")
                $sr = New-Object System.IO.StreamReader($sEntry.Open(), [System.Text.Encoding]::UTF8)
                try { $xmlText = $sr.ReadToEnd() } finally { $sr.Dispose() }
                $paragraphs = $xmlText -split '</a:p>'
                foreach ($p in $paragraphs) {
                    $matches = [regex]::Matches($p, '<a:t(?:\s[^>]*)?>([^<]*)</a:t>')
                    if ($matches.Count -gt 0) {
                        $sb = New-Object System.Text.StringBuilder
                        foreach ($m in $matches) {
                            [void]$sb.Append([System.Net.WebUtility]::HtmlDecode($m.Groups[1].Value))
                        }
                        $cleanLine = $sb.ToString().Trim()
                        if ($cleanLine) { $lines.Add($cleanLine) }
                    }
                }
            }
        }
    } catch {
        # Office XML o'qishda xato bo'lsa bo'sh qaytaramiz
    } finally {
        if ($zip) { $zip.Dispose() }
    }
    return $lines.ToArray()
}

function Invoke-ListFiles {
    param($Params)
    $sub = if ($Params -and $Params.PSObject.Properties["subpath"]) { [string]$Params.subpath } else { "" }
    $targetDir = Resolve-SafeDNPath -RelPath $sub

    if (-not (Test-Path -LiteralPath $targetDir -PathType Container)) {
        return @{ ok = $false; error = "Papka topilmadi: $sub" }
    }

    $entries = Get-ChildItem -LiteralPath $targetDir -Force |
        Where-Object {
            -not (Test-IsBlockedBotPath -FullPath $_.FullName) -and
            $_.Name -ine ".pc-bridge-secret" -and
            $_.Name -ine ".pc-bridge.pid"
        } |
        Sort-Object @{ Expression = { -not $_.PSIsContainer } }, Name |
        Select-Object -First 150

    $items = @()

    # Agar bosh papka (D:\N) so'ralgan bo'lsa, asosiy ekrandagi Slaydlar papkasini ham ko'rsatamiz
    if ($targetDir.Equals($ALLOWED_ROOT, [System.StringComparison]::OrdinalIgnoreCase) -and (Test-Path -LiteralPath $SLAYDLAR_ROOT -PathType Container)) {
        $slaydCount = (Get-ChildItem -LiteralPath $SLAYDLAR_ROOT -Force -ErrorAction SilentlyContinue | Measure-Object).Count
        $items += @{
            name = "Slaydlar (Desktop / Asosiy ekran)"
            subpath = "Slaydlar"
            type = "linked_folder"
            item_count = $slaydCount
            modified = (Get-Item -LiteralPath $SLAYDLAR_ROOT).LastWriteTime.ToString("yyyy-MM-dd HH:mm")
        }
    }

    foreach ($e in $entries) {
        $items += @{
            name = $e.Name
            path = (Get-ToolRelativePath -FullPath $e.FullName)
            type = if ($e.PSIsContainer) { "folder" } else { "file" }
            size_kb = if ($e.PSIsContainer) { $null } else { [Math]::Round($e.Length / 1024, 1) }
            modified = $e.LastWriteTime.ToString("yyyy-MM-dd HH:mm")
        }
    }

    return @{
        ok = $true
        folder = (Get-RelativeDNDisplay -FullPath $targetDir)
        available_roots = @("D:\N", "Desktop\Slaydlar (subpath: 'Slaydlar')")
        count = $items.Count
        items = $items
    }
}

function Invoke-SearchFiles {
    param($Params)
    $query = if ($Params -and $Params.PSObject.Properties["query"]) { ([string]$Params.query).Trim() } else { "" }
    if (-not $query) {
        return @{ ok = $false; error = "Qidiruv so'zi bo'sh." }
    }
    $sub = if ($Params -and $Params.PSObject.Properties["subpath"]) { ([string]$Params.subpath).Trim() } else { "" }

    $searchRoots = @()
    if ($sub) {
        $resolved = Resolve-SafeDNPath -RelPath $sub
        if (-not (Test-Path -LiteralPath $resolved -PathType Container)) {
            return @{ ok = $false; error = "Papka topilmadi: $sub" }
        }
        $searchRoots += $resolved
    } else {
        # Umumiy qidiruvda ham D:\N, ham Desktop\Slaydlar ichidan qidiramiz!
        if (Test-Path -LiteralPath $ALLOWED_ROOT -PathType Container) { $searchRoots += $ALLOWED_ROOT }
        if (Test-Path -LiteralPath $SLAYDLAR_ROOT -PathType Container) { $searchRoots += $SLAYDLAR_ROOT }
    }

    $textExtensions = @(".md", ".txt", ".html", ".htm", ".json", ".jsonc", ".js", ".css", ".csv", ".py", ".ps1", ".bat")
    $officeExtensions = @(".docx", ".pptx")
    $matchesList = @()

    foreach ($rootDir in $searchRoots) {
        if ($matchesList.Count -ge 25) { break }

        $allItems = Get-ChildItem -LiteralPath $rootDir -Recurse -Force -ErrorAction SilentlyContinue |
            Where-Object {
                -not (Test-IsBlockedBotPath -FullPath $_.FullName) -and
                -not ($_.Attributes -band [System.IO.FileAttributes]::ReparsePoint) -and
                $_.FullName -notmatch '\\(\.git|node_modules)\\' -and
                $_.Name -ine ".pc-bridge-secret" -and
                $_.Name -ine ".pc-bridge.pid"
            }

        foreach ($item in $allItems) {
            if ($matchesList.Count -ge 25) { break }

            $rel = Get-ToolRelativePath -FullPath $item.FullName
            $nameMatched = $item.Name.IndexOf($query, [System.StringComparison]::OrdinalIgnoreCase) -ge 0

            if ($item.PSIsContainer) {
                if ($nameMatched) {
                    $matchesList += @{
                        path = $rel
                        display_path = (Get-RelativeDNDisplay -FullPath $item.FullName)
                        type = "folder"
                        match_type = "nomi"
                    }
                }
                continue
            }

            $snippets = @()
            $ext = $item.Extension.ToLowerInvariant()
            if (($textExtensions -contains $ext) -and $item.Length -le 2097152) {
                try {
                    $lines = [System.IO.File]::ReadAllLines($item.FullName, [System.Text.Encoding]::UTF8)
                    for ($i = 0; $i -lt $lines.Length; $i++) {
                        if ($lines[$i].IndexOf($query, [System.StringComparison]::OrdinalIgnoreCase) -ge 0) {
                            $linePreview = $lines[$i].Trim()
                            if ($linePreview.Length -gt 180) { $linePreview = $linePreview.Substring(0, 180) + "..." }
                            $snippets += ("L" + ($i + 1) + ": " + $linePreview)
                            if ($snippets.Count -ge 3) { break }
                        }
                    }
                } catch {}
            } elseif (($officeExtensions -contains $ext) -and $item.Length -le 15728640) {
                try {
                    $officeLines = Get-OfficeDocumentLines -FilePath $item.FullName -Extension $ext
                    for ($i = 0; $i -lt $officeLines.Length; $i++) {
                        if ($officeLines[$i].IndexOf($query, [System.StringComparison]::OrdinalIgnoreCase) -ge 0) {
                            $linePreview = $officeLines[$i].Trim()
                            if ($linePreview.Length -gt 180) { $linePreview = $linePreview.Substring(0, 180) + "..." }
                            $snippets += ("L" + ($i + 1) + ": " + $linePreview)
                            if ($snippets.Count -ge 3) { break }
                        }
                    }
                } catch {}
            }

            if ($nameMatched -or $snippets.Count -gt 0) {
                $matchesList += @{
                    path = $rel
                    display_path = (Get-RelativeDNDisplay -FullPath $item.FullName)
                    type = "file"
                    size_kb = [Math]::Round($item.Length / 1024, 1)
                    match_type = if ($nameMatched -and $snippets.Count -gt 0) { "nomi_va_matni" } elseif ($nameMatched) { "nomi" } else { "matni" }
                    snippets = $snippets
                }
            }
        }
    }

    return @{
        ok = $true
        query = $query
        searched_roots = @("D:\N", "Desktop\Slaydlar")
        match_count = $matchesList.Count
        matches = $matchesList
    }
}

function Invoke-ReadFile {
    param($Params)
    $rel = if ($Params -and $Params.PSObject.Properties["path"]) { [string]$Params.path } else { "" }
    $targetFile = Resolve-SafeDNPath -RelPath $rel

    if (-not (Test-Path -LiteralPath $targetFile -PathType Leaf)) {
        return @{ ok = $false; error = "Fayl topilmadi: $rel" }
    }

    $item = Get-Item -LiteralPath $targetFile -Force
    $ext = $item.Extension.ToLowerInvariant()

    # .docx va .pptx slayd/hujjatlar matnini bevosita o'qib bera olamiz!
    if ($ext -eq ".docx" -or $ext -eq ".pptx") {
        $allLines = Get-OfficeDocumentLines -FilePath $targetFile -Extension $ext
    } else {
        $binaryExts = @(".pdf", ".ppt", ".doc", ".xlsx", ".xls", ".png", ".jpg", ".jpeg", ".gif", ".webp", ".mp3", ".mp4", ".zip", ".rar", ".7z", ".exe", ".dll")
        if ($binaryExts -contains $ext) {
            return @{
                ok = $false
                is_binary = $true
                size_kb = [Math]::Round($item.Length / 1024, 1)
                error = "Bu binar fayl ($ext). Uni foydalanuvchiga Telegram'dan fayl sifatida yuborish uchun pc_send_file qurolini ishlating."
            }
        }
        $allLines = [System.IO.File]::ReadAllLines($targetFile, [System.Text.Encoding]::UTF8)
    }

    $startLine = 1
    if ($Params.PSObject.Properties["start_line"] -and [int]$Params.start_line -ge 1) {
        $startLine = [int]$Params.start_line
    }
    $maxLines = 220
    if ($Params.PSObject.Properties["max_lines"] -and [int]$Params.max_lines -ge 1) {
        $maxLines = [Math]::Min(500, [int]$Params.max_lines)
    }

    $totalLines = $allLines.Length

    if ($totalLines -eq 0) {
        return @{
            ok = $true
            path = (Get-RelativeDNDisplay -FullPath $targetFile)
            total_lines = 0
            content = "(Fayl bo'sh yoki matn topilmadi)"
            has_more = $false
        }
    }

    $startIdx = [Math]::Min($startLine - 1, $totalLines - 1)
    $endIdx = [Math]::Min($startIdx + $maxLines - 1, $totalLines - 1)
    $slice = $allLines[$startIdx..$endIdx] -join "`n"
    if ($slice.Length -gt 20000) {
        $slice = $slice.Substring(0, 20000) + "`n... [matn qisqartirildi]"
    }

    return @{
        ok = $true
        path = (Get-RelativeDNDisplay -FullPath $targetFile)
        start_line = ($startIdx + 1)
        end_line = ($endIdx + 1)
        total_lines = $totalLines
        has_more = ($endIdx -lt ($totalLines - 1))
        content = $slice
    }
}

function Invoke-SendFile {
    param($Params)
    $rel = if ($Params -and $Params.PSObject.Properties["path"]) { [string]$Params.path } else { "" }
    $caption = if ($Params -and $Params.PSObject.Properties["caption"]) { [string]$Params.caption } else { "" }
    $uploadUrl = if ($Params -and $Params.PSObject.Properties["telegram_upload_url"]) { [string]$Params.telegram_upload_url } else { "" }
    $chatId = if ($Params -and $Params.PSObject.Properties["chat_id"]) { [string]$Params.chat_id } else { "" }

    if (-not $uploadUrl -or -not $chatId) {
        return @{ ok = $false; error = "Telegram yuklash parametrlari yetishmayapti." }
    }

    $targetFile = Resolve-SafeDNPath -RelPath $rel
    if (-not (Test-Path -LiteralPath $targetFile -PathType Leaf)) {
        return @{ ok = $false; error = "Fayl topilmadi: $rel" }
    }

    $item = Get-Item -LiteralPath $targetFile -Force
    if ($item.Length -gt 48MB) {
        return @{ ok = $false; error = "Fayl hajmi 48 MB dan katta (Telegram bot limiti 50 MB)." }
    }

    $http = New-Object System.Net.Http.HttpClient
    $http.Timeout = [TimeSpan]::FromSeconds(60)
    $form = New-Object System.Net.Http.MultipartFormDataContent
    $fs = [System.IO.File]::OpenRead($targetFile)
    try {
        $chatPart = New-Object System.Net.Http.StringContent($chatId, [System.Text.Encoding]::UTF8)
        $form.Add($chatPart, "chat_id")

        if ($caption) {
            $capText = if ($caption.Length -gt 950) { $caption.Substring(0, 950) } else { $caption }
            $capPart = New-Object System.Net.Http.StringContent($capText, [System.Text.Encoding]::UTF8)
            $form.Add($capPart, "caption")
        }

        $filePart = New-Object System.Net.Http.StreamContent($fs)
        $form.Add($filePart, "document", $item.Name)

        $resp = $http.PostAsync($uploadUrl, $form).GetAwaiter().GetResult()
        $respBytes = $resp.Content.ReadAsByteArrayAsync().GetAwaiter().GetResult()
        $respText = [System.Text.Encoding]::UTF8.GetString($respBytes)
        if (-not $resp.IsSuccessStatusCode) {
            return @{ ok = $false; error = "Telegram yuklash xatosi: $respText" }
        }
        return @{
            ok = $true
            sent_file = $item.Name
            size_kb = [Math]::Round($item.Length / 1024, 1)
            path = (Get-RelativeDNDisplay -FullPath $targetFile)
        }
    } finally {
        $fs.Dispose()
        $form.Dispose()
        $http.Dispose()
    }
}

function Invoke-SaveNote {
    param($Params)
    $rel = if ($Params -and $Params.PSObject.Properties["path"]) { [string]$Params.path } else { "" }
    $content = if ($Params -and $Params.PSObject.Properties["content"]) { [string]$Params.content } else { "" }
    $append = if ($Params -and $Params.PSObject.Properties["append"]) { [bool]$Params.append } else { $false }

    $targetFile = Resolve-SafeDNPath -RelPath $rel
    $ext = [System.IO.Path]::GetExtension($targetFile).ToLowerInvariant()

    if ($ext -ne ".md" -and $ext -ne ".txt") {
        return @{ ok = $false; error = "Xavfsizlik qoidasi: Faqat .md yoki .txt qayd fayllarini yaratish/yangilash mumkin (kod fayllariga tegilmaydi)." }
    }

    $parentDir = [System.IO.Path]::GetDirectoryName($targetFile)
    if (-not (Test-Path -LiteralPath $parentDir)) {
        New-Item -ItemType Directory -Path $parentDir -Force | Out-Null
    }

    $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
    if ($append -and (Test-Path -LiteralPath $targetFile -PathType Leaf)) {
        [System.IO.File]::AppendAllText($targetFile, "`n" + $content, $utf8NoBom)
    } else {
        [System.IO.File]::WriteAllText($targetFile, $content, $utf8NoBom)
    }

    return @{
        ok = $true
        saved_path = (Get-RelativeDNDisplay -FullPath $targetFile)
        appended = $append
    }
}

function Invoke-SaveTelegramFile {
    param($Params)
    $downloadUrl = if ($Params -and $Params.PSObject.Properties["download_url"]) { [string]$Params.download_url } else { "" }
    $folderRel = if ($Params -and $Params.PSObject.Properties["folder"]) { [string]$Params.folder } else { "docs" }
    $rawFileName = if ($Params -and $Params.PSObject.Properties["file_name"]) { [string]$Params.file_name } else { "" }
    $overwrite = if ($Params -and $Params.PSObject.Properties["overwrite"]) { [bool]$Params.overwrite } else { $false }

    if (-not $downloadUrl -or -not $downloadUrl.StartsWith("https://api.telegram.org/file/bot")) {
        return @{ ok = $false; error = "Noto'g'ri Telegram fayl yuklash manzili." }
    }

    # Xavfsiz fayl nomini yasaymiz
    $cleanName = [System.IO.Path]::GetFileName($rawFileName.Trim())
    foreach ($ch in [System.IO.Path]::GetInvalidFileNameChars()) {
        $cleanName = $cleanName.Replace([string]$ch, "_")
    }
    if (-not $cleanName) {
        $cleanName = "telegram_fayl_" + (Get-Date -Format "yyyyMMdd_HHmmss") + ".bin"
    }

    $ext = [System.IO.Path]::GetExtension($cleanName).ToLowerInvariant()
    $blockedExts = @(".exe", ".bat", ".cmd", ".ps1", ".vbs", ".vbe", ".js", ".jse", ".wsf", ".wsh", ".msi", ".scr", ".dll", ".com", ".pif", ".reg", ".hta", ".lnk")
    if ($blockedExts -contains $ext) {
        return @{ ok = $false; error = "Xavfsizlik qoidasi: Ijro etiluvchi dastur va skript fayllarini ($ext) saqlash taqiqlangan." }
    }

    $targetDir = Resolve-SafeDNPath -RelPath $folderRel
    if (-not (Test-Path -LiteralPath $targetDir)) {
        New-Item -ItemType Directory -Path $targetDir -Force | Out-Null
    }

    $destPath = Resolve-SafeDNPath -RelPath (Join-Path (Get-ToolRelativePath -FullPath $targetDir) $cleanName)
    if (-not $overwrite -and (Test-Path -LiteralPath $destPath -PathType Leaf)) {
        $baseName = [System.IO.Path]::GetFileNameWithoutExtension($cleanName)
        $stamp = Get-Date -Format "yyyyMMdd_HHmmss"
        $cleanName = "${baseName}_${stamp}${ext}"
        $destPath = Resolve-SafeDNPath -RelPath (Join-Path (Get-ToolRelativePath -FullPath $targetDir) $cleanName)
    }

    $http = New-Object System.Net.Http.HttpClient
    $http.Timeout = [TimeSpan]::FromSeconds(60)
    try {
        $bytes = $http.GetByteArrayAsync($downloadUrl).GetAwaiter().GetResult()
        [System.IO.File]::WriteAllBytes($destPath, $bytes)
        return @{
            ok = $true
            saved_path = (Get-RelativeDNDisplay -FullPath $destPath)
            file_name = $cleanName
            size_kb = [Math]::Round($bytes.Length / 1024, 1)
        }
    } finally {
        $http.Dispose()
    }
}

function Invoke-SystemInfo {
    $os = Get-CimInstance Win32_OperatingSystem -ErrorAction SilentlyContinue
    $cpu = Get-CimInstance Win32_Processor -ErrorAction SilentlyContinue | Measure-Object -Property LoadPercentage -Average
    $bat = Get-CimInstance Win32_Battery -ErrorAction SilentlyContinue | Select-Object -First 1

    $uptimeHours = $null
    $ramInfo = $null
    if ($os) {
        $span = (Get-Date) - $os.LastBootUpTime
        $uptimeHours = "$([int]$span.TotalHours) soat $($span.Minutes) daqiqa"
        $totalGb = [Math]::Round($os.TotalVisibleMemorySize / 1MB, 1)
        $freeGb = [Math]::Round($os.FreePhysicalMemory / 1MB, 1)
        $usedGb = [Math]::Round($totalGb - $freeGb, 1)
        $ramInfo = "$usedGb GB / $totalGb GB band ($freeGb GB bo'sh)"
    }

    $disks = @()
    foreach ($d in (Get-PSDrive -PSProvider FileSystem -ErrorAction SilentlyContinue | Where-Object { $_.Used -ne $null -or $_.Free -ne $null })) {
        $totalD = ($d.Used + $d.Free)
        if ($totalD -gt 0) {
            $disks += @{
                drive = "$($d.Name):"
                free_gb = [Math]::Round($d.Free / 1GB, 1)
                total_gb = [Math]::Round($totalD / 1GB, 1)
            }
        }
    }

    $batteryStr = "Statsionar kompyuter (yoki batareya yo'q)"
    if ($bat) {
        $charging = if ($bat.BatteryStatus -eq 2 -or $bat.BatteryStatus -ge 6) { "Quvvatlanmoqda" } else { "Batareyada" }
        $batteryStr = "$($bat.EstimatedChargeRemaining)% ($charging)"
    }

    $openApps = @(
        Get-Process -ErrorAction SilentlyContinue |
            Where-Object { $_.MainWindowHandle -ne 0 -and $_.MainWindowTitle } |
            Select-Object -First 15 @{ Name = "app"; Expression = { $_.ProcessName } }, @{ Name = "title"; Expression = { $_.MainWindowTitle } }
    )

    return @{
        ok = $true
        computer_name = $env:COMPUTERNAME
        uptime = $uptimeHours
        cpu_load_percent = if ($cpu -and $null -ne $cpu.Average) { [Math]::Round($cpu.Average, 0) } else { $null }
        ram = $ramInfo
        battery = $batteryStr
        disks = $disks
        open_windows = $openApps
        allowed_folders = @("D:\N", "Desktop\Slaydlar")
    }
}

function Invoke-Screenshot {
    param($Params)
    $uploadUrl = if ($Params -and $Params.PSObject.Properties["telegram_photo_url"]) { [string]$Params.telegram_photo_url } else { "" }
    $chatId = if ($Params -and $Params.PSObject.Properties["chat_id"]) { [string]$Params.chat_id } else { "" }
    $caption = if ($Params -and $Params.PSObject.Properties["caption"]) { [string]$Params.caption } else { "🖥️ Kompyuter ekrani skrinshoti" }

    if (-not $uploadUrl -or -not $chatId) {
        return @{ ok = $false; error = "Telegram rasm yuklash parametrlari yetishmayapti." }
    }

    Add-Type -AssemblyName System.Windows.Forms
    Add-Type -AssemblyName System.Drawing

    $bounds = [System.Windows.Forms.SystemInformation]::VirtualScreen
    if ($bounds.Width -le 0 -or $bounds.Height -le 0) {
        $bounds = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
    }

    $bmp = New-Object System.Drawing.Bitmap($bounds.Width, $bounds.Height)
    $gfx = [System.Drawing.Graphics]::FromImage($bmp)
    $ms = New-Object System.IO.MemoryStream
    $http = New-Object System.Net.Http.HttpClient
    $http.Timeout = [TimeSpan]::FromSeconds(45)
    $form = New-Object System.Net.Http.MultipartFormDataContent

    try {
        try {
            $gfx.CopyFromScreen($bounds.Location, [System.Drawing.Point]::Empty, $bounds.Size)
        } catch {
            return @{ ok = $false; error = "Ekran hozir qulflangan (Lock Screen) yoki o'chiq holatda, skrinshot olib bo'lmadi." }
        }

        $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
        $pngBytes = $ms.ToArray()

        $chatPart = New-Object System.Net.Http.StringContent($chatId, [System.Text.Encoding]::UTF8)
        $form.Add($chatPart, "chat_id")

        $capText = "$caption ($(Get-Date -Format 'yyyy-MM-dd HH:mm:ss'))"
        $capPart = New-Object System.Net.Http.StringContent($capText, [System.Text.Encoding]::UTF8)
        $form.Add($capPart, "caption")

        $bytePart = New-Object System.Net.Http.ByteArrayContent($pngBytes)
        $bytePart.Headers.ContentType = [System.Net.Http.Headers.MediaTypeHeaderValue]::Parse("image/png")
        $form.Add($bytePart, "photo", "screenshot_$(Get-Date -Format 'HHmmss').png")

        $resp = $http.PostAsync($uploadUrl, $form).GetAwaiter().GetResult()
        if (-not $resp.IsSuccessStatusCode) {
            $errTxt = $resp.Content.ReadAsStringAsync().GetAwaiter().GetResult()
            return @{ ok = $false; error = "Skrinshotni Telegram'ga yuborishda xato: $errTxt" }
        }

        return @{
            ok = $true
            resolution = "$($bounds.Width)x$($bounds.Height)"
            size_kb = [Math]::Round($pngBytes.Length / 1024, 1)
            sent = $true
        }
    } finally {
        $form.Dispose()
        $http.Dispose()
        $ms.Dispose()
        $gfx.Dispose()
        $bmp.Dispose()
    }
}

function Invoke-SleepPc {
    # Avval Worker'ga javob yetib borishi uchun 3 soniyali kechikish bilan alohida jarayonda Sleep beramiz
    $sleepCmd = "Start-Sleep -Seconds 3; Add-Type -AssemblyName System.Windows.Forms; [void][System.Windows.Forms.Application]::SetSuspendState([System.Windows.Forms.PowerState]::Suspend, `$false, `$false)"
    Start-Process -FilePath "powershell.exe" -WindowStyle Hidden -ArgumentList @("-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", $sleepCmd) | Out-Null
    return @{
        ok = $true
        message = "Kompyuter 3 soniyadan keyin uyqu (Sleep) rejimiga o'tadi."
    }
}

function Invoke-WebSearch {
    param($Params)
    $query = if ($Params -and $Params.PSObject.Properties["query"]) { ([string]$Params.query).Trim() } else { "" }
    if (-not $query) {
        return @{ ok = $false; error = "Qidiruv so'zi bo'sh." }
    }

    $http = New-Object System.Net.Http.HttpClient
    $http.Timeout = [TimeSpan]::FromSeconds(6)
    $http.DefaultRequestHeaders.Add("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36")
    $http.DefaultRequestHeaders.Add("Accept", "text/html,application/xhtml+xml")

    try {
        $formBody = New-Object System.Net.Http.StringContent(("q=" + [uri]::EscapeDataString($query)), [System.Text.Encoding]::UTF8, "application/x-www-form-urlencoded")
        try {
            $resp = $http.PostAsync("https://lite.duckduckgo.com/lite/", $formBody).GetAwaiter().GetResult()
            $bytes = $resp.Content.ReadAsByteArrayAsync().GetAwaiter().GetResult()
            $html = [System.Text.Encoding]::UTF8.GetString($bytes)
        } finally {
            $formBody.Dispose()
        }

        $linkMatches = [regex]::Matches($html, '<a[^>]*rel="nofollow"[^>]*href="([^"]+)"[^>]*class=''result-link''[^>]*>([\s\S]*?)</a>|<a[^>]*class=''result-link''[^>]*href="([^"]+)"[^>]*>([\s\S]*?)</a>')
        $snipMatches = [regex]::Matches($html, "<td class='result-snippet'>([\s\S]*?)</td>")

        $results = @()
        $maxCount = [Math]::Min(8, [Math]::Max($linkMatches.Count, $snipMatches.Count))
        for ($i = 0; $i -lt $maxCount; $i++) {
            $u = ""
            $t = ""
            if ($i -lt $linkMatches.Count) {
                $m = $linkMatches[$i]
                $u = if ($m.Groups[1].Value) { $m.Groups[1].Value } else { $m.Groups[3].Value }
                $rawTitle = if ($m.Groups[2].Value) { $m.Groups[2].Value } else { $m.Groups[4].Value }
                $t = [System.Net.WebUtility]::HtmlDecode(($rawTitle -replace '<[^>]+>', ' ' -replace '\s+', ' ').Trim())
            }
            $s = ""
            if ($i -lt $snipMatches.Count) {
                $rawSnip = $snipMatches[$i].Groups[1].Value
                $s = [System.Net.WebUtility]::HtmlDecode(($rawSnip -replace '<[^>]+>', ' ' -replace '\s+', ' ').Trim())
            }
            if ($t -or $s) {
                $results += @{
                    title = $t
                    url = $u
                    snippet = $s
                }
            }
        }

        return @{
            ok = $true
            results = $results
        }
    } catch {
        return @{ ok = $false; error = [string]$_.Exception.Message; results = @() }
    } finally {
        $http.Dispose()
    }
}

function Invoke-BridgeAction {
    param($Cmd)
    try {
        switch ([string]$Cmd.action) {
            "list_files"         { return (Invoke-ListFiles -Params $Cmd.params) }
            "search_files"       { return (Invoke-SearchFiles -Params $Cmd.params) }
            "read_file"          { return (Invoke-ReadFile -Params $Cmd.params) }
            "send_file"          { return (Invoke-SendFile -Params $Cmd.params) }
            "save_note"          { return (Invoke-SaveNote -Params $Cmd.params) }
            "save_telegram_file" { return (Invoke-SaveTelegramFile -Params $Cmd.params) }
            "system_info"        { return (Invoke-SystemInfo) }
            "screenshot"         { return (Invoke-Screenshot -Params $Cmd.params) }
            "sleep_pc"           { return (Invoke-SleepPc) }
            "web_search"         { return (Invoke-WebSearch -Params $Cmd.params) }
            default              { return @{ ok = $false; error = "Noma'lum buyruq: $($Cmd.action)" } }
        }
    } catch {
        return @{ ok = $false; error = [string]$_.Exception.Message }
    }
}

# Asosiy uzluksiz Long-Poll sikli
$client = New-Object System.Net.Http.HttpClient
$client.Timeout = [TimeSpan]::FromSeconds(35)
$client.DefaultRequestHeaders.Add("X-PC-Bridge-Secret", $BRIDGE_SECRET)

try {
    while ($true) {
        try {
            $pollResp = $client.GetAsync("$WORKER_BASE/pc/poll").GetAwaiter().GetResult()
            if (-not $pollResp.IsSuccessStatusCode) {
                Start-Sleep -Seconds 5
                continue
            }

            $bytes = $pollResp.Content.ReadAsByteArrayAsync().GetAwaiter().GetResult()
            $jsonText = [System.Text.Encoding]::UTF8.GetString($bytes)
            $data = $jsonText | ConvertFrom-Json

            if ($data -and $data.ok -and $null -ne $data.command) {
                $cmd = $data.command
                $actionResult = Invoke-BridgeAction -Cmd $cmd

                $resultPayload = @{
                    id = [string]$cmd.id
                    result = $actionResult
                } | ConvertTo-Json -Depth 10 -Compress

                $postContent = New-Object System.Net.Http.StringContent($resultPayload, [System.Text.Encoding]::UTF8, "application/json")
                try {
                    [void]$client.PostAsync("$WORKER_BASE/pc/result", $postContent).GetAwaiter().GetResult()
                } finally {
                    $postContent.Dispose()
                }
            }
        } catch {
            # Internet uzilsa yoki uyqu rejimidan uyg'onsa 5 soniyadan keyin qayta ulanadi
            Start-Sleep -Seconds 5
        }
    }
} finally {
    $client.Dispose()
    if ($script:BridgeMutex) {
        $script:BridgeMutex.ReleaseMutex()
        $script:BridgeMutex.Dispose()
    }
}
