#Requires -Version 5.1
<#
    CODE-F FILE OPERATIONS
    ----------------------
    New-CodefFile      create a NEW file (refuses if it exists)
    Update-CodefFile   rewrite the region between <<<CODE-F:BEGIN key>>> / <<<CODE-F:END key>>>
    Edit-CodefFile     exact-string replacement, verified occurrence count
    Set-CodefFile      full replacement, mandatory backup + confirmation
    Test-CodefTree     integrity checks (encoding, balance, empty files)

    No operation is allowed to silently destroy existing work.
#>
Set-StrictMode -Version Latest

$script:CodefRoot = Split-Path -Parent (Split-Path -Parent $PSCommandPath)
$script:BackupRoot = Join-Path $script:CodefRoot '.codef-backups'

function Get-CodefRoot { if ($env:CODEF_ROOT) { $env:CODEF_ROOT } else { $script:CodefRoot } }

function Resolve-CodefPath {
    param([Parameter(Mandatory)][string]$Path)
    if ([System.IO.Path]::IsPathRooted($Path)) { return [System.IO.Path]::GetFullPath($Path) }
    return [System.IO.Path]::GetFullPath((Join-Path (Get-CodefRoot) $Path))
}

function Backup-CodefFile {
    param([Parameter(Mandatory)][string]$FullPath)
    $root = Get-CodefRoot
    $rel  = $FullPath.Substring($root.Length).TrimStart('\','/')
    $stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
    $dest  = Join-Path $script:BackupRoot (Join-Path $stamp $rel)
    New-Item -ItemType Directory -Force -Path (Split-Path -Parent $dest) | Out-Null
    Copy-Item -LiteralPath $FullPath -Destination $dest -Force
    Write-Host "  backup   .codef-backups\$stamp\$rel" -ForegroundColor DarkGray
    return $dest
}

function Assert-CodefWrite {
    param([string]$FullPath, [string]$Content)
    if (-not (Test-Path -LiteralPath $FullPath)) { throw "VERIFY FAIL: file not found after write: $FullPath" }
    $read = [System.IO.File]::ReadAllText($FullPath)
    $a = ($Content -replace "`r`n", "`n").TrimEnd()
    $b = ($read    -replace "`r`n", "`n").TrimEnd()
    if ($a -ne $b) {
        throw "VERIFY FAIL: content mismatch after write: $FullPath (wrote $($a.Length) chars, read $($b.Length))"
    }
    $bytes = [System.IO.File]::ReadAllBytes($FullPath)
    if ($bytes.Length -ge 3 -and $bytes[0] -eq 0xEF -and $bytes[1] -eq 0xBB -and $bytes[2] -eq 0xBF) {
        throw "VERIFY FAIL: UTF-8 BOM detected in $FullPath"
    }
}

function New-CodefFile {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)][string]$Path,
        [Parameter(Mandatory)][AllowEmptyString()][string]$Content,
        [switch]$Force
    )
    $full = Resolve-CodefPath $Path
    if (Test-Path -LiteralPath $full) {
        if (-not $Force) {
            throw "REFUSED: '$Path' already exists. Use Set-CodefFile for a backed-up replacement, or Update-CodefFile for a targeted change."
        }
        Backup-CodefFile -FullPath $full | Out-Null
    }
    $dir = Split-Path -Parent $full
    if ($dir -and -not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Force -Path $dir | Out-Null }
    [System.IO.File]::WriteAllText($full, $Content, (New-Object System.Text.UTF8Encoding($false)))
    Assert-CodefWrite -FullPath $full -Content $Content
    Write-Host "  created  $Path" -ForegroundColor Green
}

function Set-CodefFile {
    [CmdletBinding(SupportsShouldProcess, ConfirmImpact='High')]
    param(
        [Parameter(Mandatory)][string]$Path,
        [Parameter(Mandatory)][AllowEmptyString()][string]$Content
    )
    $full = Resolve-CodefPath $Path
    if (-not (Test-Path -LiteralPath $full)) { return New-CodefFile -Path $Path -Content $Content }
    if (-not $PSCmdlet.ShouldProcess($Path, 'Replace entire file (backup first)')) { return }
    Backup-CodefFile -FullPath $full | Out-Null
    [System.IO.File]::WriteAllText($full, $Content, (New-Object System.Text.UTF8Encoding($false)))
    Assert-CodefWrite -FullPath $full -Content $Content
    Write-Host "  replaced $Path" -ForegroundColor Yellow
}

function Update-CodefFile {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)][string]$Path,
        [Parameter(Mandatory)][string]$Block,
        [Parameter(Mandatory)][AllowEmptyString()][string]$Content
    )
    $full = Resolve-CodefPath $Path
    if (-not (Test-Path -LiteralPath $full)) { throw "Not found: $Path" }
    $begin = "<<<CODE-F:BEGIN $Block>>>"
    $end   = "<<<CODE-F:END $Block>>>"
    $current = [System.IO.File]::ReadAllText($full)
    $i = $current.IndexOf($begin, [System.StringComparison]::Ordinal)
    if ($i -lt 0) {
        $sep = if ($current.EndsWith("`n")) { '' } else { "`n" }
        $next = $current + $sep + $begin + "`n" + $Content.Trim("`r","`n") + "`n" + $end + "`n"
    } else {
        $j = $current.IndexOf($end, $i, [System.StringComparison]::Ordinal)
        if ($j -lt 0) { throw "Malformed block '$Block' in $Path -- BEGIN without END. Aborting." }
        $next = $current.Substring(0, $i) + $begin + "`n" + $Content.Trim("`r","`n") + "`n" + $end + $current.Substring($j + $end.Length)
    }
    Backup-CodefFile -FullPath $full | Out-Null
    [System.IO.File]::WriteAllText($full, $next, (New-Object System.Text.UTF8Encoding($false)))
    Assert-CodefWrite -FullPath $full -Content $next
    Write-Host "  updated  $Path  [$Block]" -ForegroundColor Cyan
}

function Edit-CodefFile {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)][string]$Path,
        [Parameter(Mandatory)][string]$Find,
        [Parameter(Mandatory)][AllowEmptyString()][string]$Replace,
        [int]$ExpectedCount = 1
    )
    $full = Resolve-CodefPath $Path
    if (-not (Test-Path -LiteralPath $full)) { throw "Not found: $Path" }
    $current = [System.IO.File]::ReadAllText($full)
    $count = ([regex]::Matches($current, [regex]::Escape($Find))).Count
    if ($count -ne $ExpectedCount) {
        throw "REFUSED: expected $ExpectedCount occurrence(s) of the search text in $Path, found $count. Nothing was written."
    }
    $next = $current.Replace($Find, $Replace)
    Backup-CodefFile -FullPath $full | Out-Null
    [System.IO.File]::WriteAllText($full, $next, (New-Object System.Text.UTF8Encoding($false)))
    Assert-CodefWrite -FullPath $full -Content $next
    Write-Host "  edited   $Path  ($ExpectedCount replacement)" -ForegroundColor Cyan
}

function Test-CodefTree {
    $root = Get-CodefRoot
    $files = Get-ChildItem -Path $root -Recurse -File -Include *.ts,*.tsx,*.css,*.json,*.mjs,*.ps1 -ErrorAction SilentlyContinue |
             Where-Object { $_.FullName -notmatch '\\(node_modules|\.next|\.git|\.codef-backups)\\' }
    $problems = @()
    foreach ($f in $files) {
        $text = [System.IO.File]::ReadAllText($f.FullName)
        if ($text.Trim().Length -eq 0) { $problems += "EMPTY: $($f.FullName)" }
        $bytes = [System.IO.File]::ReadAllBytes($f.FullName)
        if ($bytes.Length -ge 3 -and $bytes[0] -eq 0xEF -and $bytes[1] -eq 0xBB -and $bytes[2] -eq 0xBF) {
            $problems += "BOM: $($f.FullName)"
        }
        if ($f.Extension -in '.ts','.tsx','.mjs') {
            $o = ([regex]::Matches($text, '\{')).Count
            $c = ([regex]::Matches($text, '\}')).Count
            if ($o -ne $c) { $problems += "BRACES ${o}/${c}: $($f.FullName)" }
        }
    }
    if ($problems.Count -eq 0) {
        Write-Host "TREE OK -- $($files.Count) source files, no structural problems." -ForegroundColor Green
    } else {
        $problems | ForEach-Object { Write-Host "  $_" -ForegroundColor Red }
        throw "Tree verification failed with $($problems.Count) problem(s)."
    }
}

Write-Host "CODE-F file ops loaded. Root: $(Get-CodefRoot)" -ForegroundColor DarkCyan
