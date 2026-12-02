param(
    [Parameter(Mandatory=$true,ValueFromRemainingArguments=$true)]
    [string[]]$Files
)

$ErrorActionPreference = 'Stop'
$publisher = $env:NIAN_WINDOWS_PUBLISHER
if ([string]::IsNullOrWhiteSpace($publisher) -or $publisher -notmatch 'CN=') {
    throw 'NIAN_WINDOWS_PUBLISHER must contain the expected Authenticode subject.'
}

foreach ($file in $Files) {
    $full = (Resolve-Path -LiteralPath $file).Path
    $sig = Get-AuthenticodeSignature -LiteralPath $full
    if ($sig.Status -ne 'Valid' -or !$sig.TimeStamperCertificate -or $sig.SignerCertificate.Subject -cne $publisher) {
        throw "Invalid, untimestamped, or unexpected Authenticode signature: $([IO.Path]::GetFileName($full)) ($($sig.Status))"
    }
    Write-Output "Valid Authenticode signature: $([IO.Path]::GetFileName($full))"
}
