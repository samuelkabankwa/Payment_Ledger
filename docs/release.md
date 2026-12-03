# Building the release APK

The Android app must be signed with the same key for every release. Android
only installs an update if it is signed with the key the app was first
installed with.

**Keep the key and its password safe and backed up.** If either is lost, no
update can be installed over the app. It would have to be removed and
installed again, which deletes the records on the phone.

Never put the key or its password in this project or in git. `.gitignore`
blocks `*.jks`, `*.keystore`, `*.p12` and `keystore.properties` as a safety
net.

## Tools on this PC

- Java 21: `C:\Users\HP\jdk21\jdk-21.0.12.1+1`
- Android SDK: `C:\Users\HP\android-sdk`

## 1. Create the signing key (once)

Run this in PowerShell. It asks for a password twice. Choose a strong one and
store it in your password manager.

```powershell
New-Item -ItemType Directory -Force C:\Users\HP\keys
& 'C:\Users\HP\jdk21\jdk-21.0.12.1+1\bin\keytool.exe' -genkeypair -v -keystore C:\Users\HP\keys\payment-ledger-release.jks -alias payment-ledger -keyalg RSA -keysize 4096 -validity 10000 -dname "CN=Payment Ledger"
```

Then back up `C:\Users\HP\keys\payment-ledger-release.jks` with your other
encrypted secrets.

## 2. Build a signed release

From `C:\Dev\active\payment-ledger\web`, build the web app and copy it into
the Android project:

```powershell
npm run build; npx cap sync android
```

Then build and sign. The password is typed in, kept only in this terminal
while Gradle runs, and removed afterwards:

```powershell
$env:LEDGER_KEYSTORE='C:\Users\HP\keys\payment-ledger-release.jks'; $env:LEDGER_STORE_PASSWORD = Read-Host 'Key password' -MaskInput; $env:JAVA_HOME='C:\Users\HP\jdk21\jdk-21.0.12.1+1'; $env:ANDROID_HOME='C:\Users\HP\android-sdk'; Set-Location C:\Dev\active\payment-ledger\web\android; .\gradlew.bat assembleRelease --no-daemon; Remove-Item Env:LEDGER_STORE_PASSWORD
```

The signed APK is `web\android\app\build\outputs\apk\release\app-release.apk`.
Without the key settings, Gradle makes `app-release-unsigned.apk` instead,
which phones will not install.

## 3. Next releases

Raise `versionCode` (by 1) and `versionName` in
`web/android/app/build.gradle`, then repeat step 2 with the same key.

## Installing over a test (debug) build

A debug build is signed with a different key, so the release cannot be
installed over it. Before removing the debug app from a phone, send or back
up its records (Files tab), then bring them back in after installing the
release.
