$ErrorActionPreference = 'Stop'

try {
  $b64 = [Console]::In.ReadToEnd()
  if ([string]::IsNullOrWhiteSpace($b64)) {
    @{ available = $true; text = ""; lines = @(); error = "Empty image input." } | ConvertTo-Json -Depth 4 -Compress
    exit 0
  }

  $bytes = [Convert]::FromBase64String($b64.Trim())

  Add-Type -AssemblyName System.Runtime.WindowsRuntime
  [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType=WindowsRuntime] | Out-Null
  [Windows.Graphics.Imaging.BitmapDecoder, Windows.Foundation, ContentType=WindowsRuntime] | Out-Null
  [Windows.Storage.Streams.InMemoryRandomAccessStream, Windows.Foundation, ContentType=WindowsRuntime] | Out-Null
  [Windows.Storage.Streams.DataWriter, Windows.Foundation, ContentType=WindowsRuntime] | Out-Null

  $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
  if ($null -eq $engine) {
    $langs = [Windows.Media.Ocr.OcrEngine]::AvailableRecognizerLanguages
    if ($langs.Count -gt 0) {
      $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($langs[0])
    }
  }

  if ($null -eq $engine) {
    @{
      available = $false
      engine = "Windows.Media.Ocr"
      text = ""
      lines = @()
      error = "No Windows OCR recognizer language packs are installed."
    } | ConvertTo-Json -Depth 4 -Compress
    exit 0
  }

  $asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
  })[0]

  function AwaitWinRt($WinRtTask, $ResultType) {
    $asTask = $asTaskGeneric.MakeGenericMethod($ResultType)
    $netTask = $asTask.Invoke($null, @($WinRtTask))
    $netTask.Wait(-1) | Out-Null
    return $netTask.Result
  }

  $ras = New-Object Windows.Storage.Streams.InMemoryRandomAccessStream
  $writer = New-Object Windows.Storage.Streams.DataWriter($ras.GetOutputStreamAt(0))
  $writer.WriteBytes($bytes)
  [void](AwaitWinRt ($writer.StoreAsync()) ([UInt32]))
  [void]$writer.DetachStream()
  $writer.Dispose()
  $ras.Seek(0)

  $decoder = AwaitWinRt ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($ras)) ([Windows.Graphics.Imaging.BitmapDecoder])
  $sbmp = AwaitWinRt ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
  $ocrRes = AwaitWinRt ($engine.RecognizeAsync($sbmp)) ([Windows.Media.Ocr.OcrResult])

  $sbmp.Dispose()
  $ras.Dispose()

  $linesOut = @()
  foreach ($line in $ocrRes.Lines) {
    $wordsOut = @()
    $minX = [double]::MaxValue
    $minY = [double]::MaxValue
    $maxX = 0.0
    $maxY = 0.0

    foreach ($word in $line.Words) {
      $r = $word.BoundingRect
      $wx = [int][Math]::Round($r.X)
      $wy = [int][Math]::Round($r.Y)
      $ww = [int][Math]::Round($r.Width)
      $wh = [int][Math]::Round($r.Height)

      if ($r.X -lt $minX) { $minX = $r.X }
      if ($r.Y -lt $minY) { $minY = $r.Y }
      if (($r.X + $r.Width) -gt $maxX) { $maxX = $r.X + $r.Width }
      if (($r.Y + $r.Height) -gt $maxY) { $maxY = $r.Y + $r.Height }

      $wordsOut += @{
        text = $word.Text
        boundingBox = @{
          x = $wx
          y = $wy
          width = $ww
          height = $wh
        }
      }
    }

    $lx = if ($minX -eq [double]::MaxValue) { 0 } else { [int][Math]::Round($minX) }
    $ly = if ($minY -eq [double]::MaxValue) { 0 } else { [int][Math]::Round($minY) }
    $lw = if ($minX -eq [double]::MaxValue) { 0 } else { [int][Math]::Round([Math]::Max(0, $maxX - $minX)) }
    $lh = if ($minY -eq [double]::MaxValue) { 0 } else { [int][Math]::Round([Math]::Max(0, $maxY - $minY)) }

    $linesOut += @{
      text = $line.Text
      boundingBox = @{
        x = $lx
        y = $ly
        width = $lw
        height = $lh
      }
      words = $wordsOut
    }
  }

  $out = @{
    available = $true
    engine = "Windows.Media.Ocr"
    language = $engine.RecognizerLanguage.LanguageTag
    text = $ocrRes.Text
    lines = $linesOut
  }

  $out | ConvertTo-Json -Depth 6 -Compress
} catch {
  @{
    available = $false
    engine = "Windows.Media.Ocr"
    text = ""
    lines = @()
    error = $_.Exception.Message
  } | ConvertTo-Json -Depth 4 -Compress
  exit 1
}
