param(
    [Parameter(Mandatory=$true)][ValidateSet('close','point','tap','drag','tray')][string]$Action,
    [Parameter(Mandatory=$true)][int]$ProcessId,
    [double]$X, [double]$Y, [double]$ToX, [double]$ToY
)

$ErrorActionPreference = 'Stop'
Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class NianPointer {
    [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr v);
    [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
    [DllImport("user32.dll")] public static extern void mouse_event(uint f,int x,int y,uint d,IntPtr e);
    [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h,uint m,IntPtr w,IntPtr l);
    [StructLayout(LayoutKind.Sequential)] public struct Point {
        public int X, Y;
        public Point(int x,int y){ X=x; Y=y; }
    }
    [DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(Point p);
    [DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr w,uint flag);
    [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr w,out uint pid);
    [DllImport("user32.dll")] public static extern Int32 GetWindowLong(IntPtr w,int index);
}
'@
[void][NianPointer]::SetProcessDpiAwarenessContext([IntPtr](-4))

if ($Action -eq 'close') {
    $handle = (Get-Process -Id $ProcessId).MainWindowHandle
    if (!$handle -or ![NianPointer]::PostMessage($handle,0x10,[IntPtr]::Zero,[IntPtr]::Zero)) {
        throw 'Cannot close the test window'
    }
    exit
}

function Move-Pointer([int]$px,[int]$py) {
    if (![NianPointer]::SetCursorPos($px,$py)) { throw 'Could not move desktop pointer. Use an unlocked interactive session.' }
}

function Click-Pointer {
    [NianPointer]::mouse_event(2,0,0,0,[IntPtr]::Zero)
    Start-Sleep -Milliseconds 65
    [NianPointer]::mouse_event(4,0,0,0,[IntPtr]::Zero)
}

if ($Action -eq 'tray') {
    Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes
    $root = [System.Windows.Automation.AutomationElement]::RootElement
    $children = [System.Windows.Automation.TreeScope]::Children
    $tree = [System.Windows.Automation.TreeScope]::Descendants
    $label = [string][char]0x5ff5 + [char]0x5ff5
    $found = $null
    for ($i=0; $i -lt 2 -and !$found; $i++) {
        $byTaskbar = [System.Windows.Automation.PropertyCondition]::new(
            [System.Windows.Automation.AutomationElement]::ClassNameProperty, 'Shell_TrayWnd')
        $byOverflow = [System.Windows.Automation.PropertyCondition]::new(
            [System.Windows.Automation.AutomationElement]::ClassNameProperty, 'TopLevelWindowForOverflowXamlIsland')
        $byOldOverflow = [System.Windows.Automation.PropertyCondition]::new(
            [System.Windows.Automation.AutomationElement]::ClassNameProperty, 'NotifyIconOverflowWindow')
        $surfaces = $root.FindAll($children,[System.Windows.Automation.OrCondition]::new($byTaskbar,$byOverflow,$byOldOverflow))
        $byButton = [System.Windows.Automation.PropertyCondition]::new(
            [System.Windows.Automation.AutomationElement]::ControlTypeProperty, [System.Windows.Automation.ControlType]::Button)
        $buttons = @($surfaces | ForEach-Object { $_.FindAll($tree,$byButton) } | Where-Object { !$_.Current.IsOffscreen })
        $found = $buttons | Where-Object {
            $_.Current.AutomationId -match 'SystemTrayIcon|NotifyItemIcon' -and $_.Current.Name.TrimStart() -like "$label*"
        } | Select-Object -First 1
        if (!$found -and $i -eq 0) {
            $overflow = $buttons | Where-Object {
                $_.Current.Name -match 'hidden icons|\u9690\u85cf.*\u56fe\u6807' -and !$_.Current.IsOffscreen
            } | Select-Object -First 1
            if (!$overflow) { break }
            $r = $overflow.Current.BoundingRectangle
            Move-Pointer ($r.X+$r.Width/2) ($r.Y+$r.Height/2)
            Click-Pointer
            Start-Sleep -Milliseconds 400
        }
    }
    if (!$found) { throw 'Nian system tray icon is not exposed to UI Automation' }
    $r = $found.Current.BoundingRectangle
    Move-Pointer ($r.X+$r.Width/2) ($r.Y+$r.Height/2)
    Click-Pointer
    exit
}

Move-Pointer $X $Y
Start-Sleep -Milliseconds 190
if ($Action -in 'tap','drag' -or $env:NIAN_TRACE_POINTER -eq '1') {
    $hit = [NianPointer]::WindowFromPoint([NianPointer+Point]::new($X,$Y))
    $hostWindow = [NianPointer]::GetAncestor($hit,2)
    [uint32]$ownerId = 0
    [void][NianPointer]::GetWindowThreadProcessId($hostWindow,[ref]$ownerId)
    if ($env:NIAN_TRACE_POINTER -eq '1') {
        "native point ($X,$Y): pid=$ownerId expected=$ProcessId ex={0:X}" -f [NianPointer]::GetWindowLong($hostWindow,-20)
    }
    if ($Action -in 'tap','drag' -and $ownerId -ne $ProcessId) { throw 'Pointer outside the QA window; refusing to click.' }
}
if ($Action -eq 'tap') { Click-Pointer }
if ($Action -eq 'drag') {
    [NianPointer]::mouse_event(2,0,0,0,[IntPtr]::Zero)
    try {
        for ($i=1; $i -le 12; $i++) {
            Move-Pointer ($X+($ToX-$X)*$i/12) ($Y+($ToY-$Y)*$i/12)
            Start-Sleep -Milliseconds 38
        }
    } finally {
        [NianPointer]::mouse_event(4,0,0,0,[IntPtr]::Zero)
    }
}
