param(
    [string]$Avd = 'RunBunCalc_API37_Play'
)

$ErrorActionPreference = 'Stop'

function Invoke-Checked {
    param([string]$Command, [string[]]$Arguments)

    & $Command @Arguments
    if ($LASTEXITCODE -ne 0) {
        throw "$Command exited with code $LASTEXITCODE."
    }
}

if (-not $env:JAVA_HOME -or -not (Test-Path (Join-Path $env:JAVA_HOME 'bin\javac.exe'))) {
    throw 'Set JAVA_HOME to the JDK 21 installation directory, then restart Copilot.'
}
if (-not $env:ANDROID_HOME) {
    $env:ANDROID_HOME = Join-Path $env:LOCALAPPDATA 'Android\Sdk'
}
$adb = Join-Path $env:ANDROID_HOME 'platform-tools\adb.exe'
if (-not (Test-Path $adb)) {
    throw 'Set ANDROID_HOME to the Android SDK directory and install Android SDK Platform-Tools.'
}
if (-not (Get-Command android.exe -ErrorAction SilentlyContinue)) {
    throw 'Install the Android CLI and add android.exe to PATH.'
}

function Find-AvdSerial {
    foreach ($line in (Invoke-Checked $adb @('devices'))) {
        if ($line -match '^(emulator-\d+)\s+device$') {
            $serial = $Matches[1]
            $name = & $adb -s $serial emu avd name
            if ($LASTEXITCODE -eq 0 -and $name -contains $Avd) {
                return $serial
            }
        }
    }
}

Push-Location (Join-Path $PSScriptRoot '..\..')
try {
    $serial = Find-AvdSerial
    if (-not $serial) {
        Invoke-Checked 'android.exe' @('emulator', 'start', $Avd)
        $serial = Find-AvdSerial
        if (-not $serial) {
            throw "Could not find the running emulator '$Avd'."
        }
    }

    if (-not (Test-Path 'node_modules\.bin\webpack.cmd')) {
        Invoke-Checked 'npm.cmd' @('ci')
    }
    if (-not (Test-Path 'app\node_modules\.bin\cap.cmd')) {
        Invoke-Checked 'npm.cmd' @('ci', '--prefix', 'app')
    }
    Invoke-Checked 'npm.cmd' @('--prefix', 'app', 'run', 'android:sync')
    Invoke-Checked '.\app\android\gradlew.bat' @('-p', 'app\android', '--console=plain', ':app:assembleDebug')

    $apk = (Resolve-Path 'app\android\app\build\outputs\apk\debug\app-debug.apk').Path
    $currentUser = Invoke-Checked $adb @('-s', $serial, 'shell', 'am', 'get-current-user')
    $state = Invoke-Checked $adb @('-s', $serial, 'shell', 'am', 'get-started-user-state', $currentUser)
    if ($state -eq 'RUNNING_UNLOCKED') {
        Invoke-Checked 'android.exe' @('run', "--device=$serial", "--apks=$apk", '--use-delta-install=false')
    }
    else {
        Invoke-Checked 'android.exe' @('install', "--device=$serial", "--apks=$apk", '--use-delta-install=false')
        Write-Warning "Installed on $Avd ($serial). Unlock the emulator and open RnB Calc to test."
    }
}
finally {
    Pop-Location
}
