# Genera los audios que usa la vista /obs para anunciar balotas y premios.
# Ejecutar desde la carpeta web:  powershell -ExecutionPolicy Bypass -File scripts/generate-obs-audio.ps1
# Requiere una voz de Windows en español (por defecto "Microsoft Helena Desktop").

param(
  [string]$Voice = "Microsoft Helena Desktop",
  [int]$Rate = -1
)

Add-Type -AssemblyName System.Speech

$outDir = Join-Path $PSScriptRoot "..\public\audio\obs"
New-Item -ItemType Directory -Force -Path $outDir | Out-Null

$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer
$voices = $synth.GetInstalledVoices() | ForEach-Object { $_.VoiceInfo.Name }
if ($voices -notcontains $Voice) {
  $fallback = $synth.GetInstalledVoices() |
    Where-Object { $_.VoiceInfo.Culture.Name -like "es-*" } |
    Select-Object -First 1
  if (-not $fallback) {
    throw "No hay una voz en español instalada en Windows."
  }
  $Voice = $fallback.VoiceInfo.Name
}
$synth.SelectVoice($Voice)
$synth.Rate = $Rate
$synth.Volume = 100

$format = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(
  22050,
  [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen,
  [System.Speech.AudioFormat.AudioChannel]::Mono
)

$units = @("cero", "uno", "dos", "tres", "cuatro", "cinco", "seis", "siete", "ocho", "nueve")
$tens = @{
  10 = "diez"; 11 = "once"; 12 = "doce"; 13 = "trece"; 14 = "catorce"
  15 = "quince"; 16 = "dieciséis"; 17 = "diecisiete"; 18 = "dieciocho"; 19 = "diecinueve"
  20 = "veinte"; 30 = "treinta"; 40 = "cuarenta"; 50 = "cincuenta"
  60 = "sesenta"; 70 = "setenta"; 80 = "ochenta"; 90 = "noventa"
}

$veinti = @{
  21 = "veintiuno"; 22 = "veintidós"; 23 = "veintitrés"; 24 = "veinticuatro"
  25 = "veinticinco"; 26 = "veintiséis"; 27 = "veintisiete"
  28 = "veintiocho"; 29 = "veintinueve"
}

function Get-NumberName([int]$n) {
  if ($n -lt 10) { return $units[$n] }
  if ($tens.ContainsKey($n)) { return $tens[$n] }
  if ($veinti.ContainsKey($n)) { return $veinti[$n] }
  $ten = [int]([math]::Floor($n / 10) * 10)
  return "$($tens[$ten]) y $($units[$n % 10])"
}

function Save-Clip([string]$file, [string]$text) {
  $path = Join-Path $outDir $file
  $synth.SetOutputToWaveFile($path, $format)
  $synth.Speak($text)
  $synth.SetOutputToNull()
  $size = (Get-Item -LiteralPath $path).Length
  Write-Host ("{0,-14} {1,8:N0} bytes  {2}" -f $file, $size, $text)
}

for ($n = 1; $n -le 90; $n++) {
  Save-Clip ("n{0:D2}.wav" -f $n) (Get-NumberName $n)
}

Save-Clip "linea.wav" "Premio de línea."
Save-Clip "bingo.wav" "Premio de bingo."
Save-Clip "finalizado.wav" "Bingo finalizado."
Save-Clip "seguimos.wav" "Seguimos para bingo."

$synth.Dispose()
Write-Host "Listo. Audios generados en $outDir usando la voz '$Voice'."
