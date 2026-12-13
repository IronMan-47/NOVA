param(
  [switch]$IncludeUiElements = $false,
  [int]$MaxUiElements = 40
)

$ErrorActionPreference = 'Stop'

try {
  Add-Type @"
using System;
using System.Runtime.InteropServices;
using System.Text;

public class AuraWin32 {
  [StructLayout(LayoutKind.Sequential)]
  public struct RECT {
    public int Left;
    public int Top;
    public int Right;
    public int Bottom;
  }

  [DllImport("user32.dll")]
  public static extern IntPtr GetForegroundWindow();

  [DllImport("user32.dll", CharSet = CharSet.Unicode)]
  public static extern int GetWindowText(IntPtr hWnd, StringBuilder text, int count);

  [DllImport("user32.dll")]
  public static extern int GetWindowTextLength(IntPtr hWnd);

  [DllImport("user32.dll")]
  public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);

  [DllImport("user32.dll")]
  public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

  [DllImport("user32.dll")]
  public static extern bool IsWindowVisible(IntPtr hWnd);

  [DllImport("user32.dll")]
  public static extern bool IsIconic(IntPtr hWnd);
}
"@

  $hwnd = [AuraWin32]::GetForegroundWindow()
  $timestamp = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()

  if ($hwnd -eq [IntPtr]::Zero) {
    $out = @{
      hasForegroundWindow = $false
      timestamp = $timestamp
      error = "No foreground window detected."
      uiElements = @()
    }
    $out | ConvertTo-Json -Depth 4 -Compress
    exit 0
  }

  $hwndHex = "0x{0:X}" -f $hwnd.ToInt64()
  $len = [AuraWin32]::GetWindowTextLength($hwnd)
  $sb = New-Object System.Text.StringBuilder($len + 2)
  if ($len -gt 0) {
    [void][AuraWin32]::GetWindowText($hwnd, $sb, $sb.Capacity)
  }
  $title = $sb.ToString()

  $rect = New-Object AuraWin32+RECT
  $hasRect = [AuraWin32]::GetWindowRect($hwnd, [ref]$rect)
  $x = if ($hasRect) { $rect.Left } else { 0 }
  $y = if ($hasRect) { $rect.Top } else { 0 }
  $width = if ($hasRect) { [Math]::Max(0, $rect.Right - $rect.Left) } else { 0 }
  $height = if ($hasRect) { [Math]::Max(0, $rect.Bottom - $rect.Top) } else { 0 }

  [uint32]$procId = 0
  [void][AuraWin32]::GetWindowThreadProcessId($hwnd, [ref]$procId)

  $processName = "unknown"
  $processExited = $false
  if ($procId -gt 0) {
    try {
      $proc = Get-Process -Id $procId -ErrorAction Stop
      $processName = $proc.ProcessName
    } catch {
      $processExited = $true
      $processName = "exited"
    }
  }

  $isVisible = [AuraWin32]::IsWindowVisible($hwnd)
  $isMinimized = [AuraWin32]::IsIconic($hwnd)

  $protectedProcesses = @('lockapp', 'credentialuibroker', 'consent', 'logonui', 'csrss', 'dwm', 'winlogon')
  $lowerProc = $processName.ToLowerInvariant()

  $eligible = $true
  $ineligibilityReason = $null

  if ($protectedProcesses -contains $lowerProc) {
    $eligible = $false
    $ineligibilityReason = "Protected Windows security or system desktop ($processName)."
  } elseif ($processExited) {
    $eligible = $false
    $ineligibilityReason = "Foreground process exited during inspection."
  } elseif (-not $isVisible -or $isMinimized) {
    $eligible = $false
    $ineligibilityReason = "Foreground window is hidden or minimized."
  } elseif ($width -le 0 -or $height -le 0) {
    $eligible = $false
    $ineligibilityReason = "Foreground window has zero-area bounds."
  }

  $uiElements = @()
  $uiaError = $null

  if ($IncludeUiElements -and $eligible) {
    try {
      Add-Type -AssemblyName UIAutomationClient
      Add-Type -AssemblyName UIAutomationTypes

      $root = [System.Windows.Automation.AutomationElement]::FromHandle($hwnd)
      if ($null -ne $root) {
        $cond = [System.Windows.Automation.Condition]::TrueCondition
        # Inspect immediate children and second-level elements bounded to avoid UIA hangs
        $children = $root.FindAll([System.Windows.Automation.TreeScope]::Children, $cond)
        $queue = New-Object System.Collections.Queue
        foreach ($c in $children) {
          $queue.Enqueue(@{ el = $c; depth = 1 })
        }

        $seen = 0
        while ($queue.Count -gt 0 -and $uiElements.Count -lt $MaxUiElements -and $seen -lt 160) {
          $item = $queue.Dequeue()
          $el = $item.el
          $depth = $item.depth
          $seen++

          try {
            $cur = $el.Current
            $ct = $cur.ControlType.ProgrammaticName
            $name = $cur.Name
            $b = $cur.BoundingRectangle

            $mappedType = $null
            switch ($ct) {
              'ControlType.Button' { $mappedType = 'button' }
              'ControlType.Edit' { $mappedType = 'input' }
              'ControlType.Document' { $mappedType = 'input' }
              'ControlType.Menu' { $mappedType = 'menu' }
              'ControlType.MenuBar' { $mappedType = 'menu' }
              'ControlType.MenuItem' { $mappedType = 'menu' }
              'ControlType.Tab' { $mappedType = 'tab' }
              'ControlType.TabItem' { $mappedType = 'tab' }
              'ControlType.Text' { $mappedType = 'text' }
            }

            if ($null -ne $mappedType -and -not [string]::IsNullOrWhiteSpace($name) -and -not [double]::IsInfinity($b.Width) -and $b.Width -gt 0 -and $b.Height -gt 0) {
              $uiElements += @{
                type = $mappedType
                label = $name.Trim().Substring(0, [Math]::Min(120, $name.Trim().Length))
                bounds = @{
                  x = [int][Math]::Round($b.X)
                  y = [int][Math]::Round($b.Y)
                  width = [int][Math]::Round($b.Width)
                  height = [int][Math]::Round($b.Height)
                }
              }
            }

            if ($depth -lt 3 -and $uiElements.Count -lt $MaxUiElements) {
              $sub = $el.FindAll([System.Windows.Automation.TreeScope]::Children, $cond)
              foreach ($s in $sub) {
                if ($queue.Count -lt 200) {
                  $queue.Enqueue(@{ el = $s; depth = $depth + 1 })
                }
              }
            }
          } catch {
            # Ignore transient UIA element access failures
          }
        }
      }
    } catch {
      $uiaError = $_.Exception.Message
    }
  }

  $out = @{
    hasForegroundWindow = $true
    hwnd = $hwndHex
    processId = [int]$procId
    processName = $processName
    windowTitle = $title
    bounds = @{
      x = $x
      y = $y
      width = $width
      height = $height
    }
    timestamp = $timestamp
    eligibleForCapture = $eligible
    ineligibilityReason = $ineligibilityReason
    uiElements = $uiElements
    uiaError = $uiaError
  }

  $out | ConvertTo-Json -Depth 5 -Compress
} catch {
  $errOut = @{
    hasForegroundWindow = $false
    timestamp = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    error = $_.Exception.Message
    uiElements = @()
  }
  $errOut | ConvertTo-Json -Depth 3 -Compress
  exit 1
}
