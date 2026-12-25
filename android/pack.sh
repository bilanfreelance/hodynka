#!/bin/bash
# Збірка APK без Google SDK. Ключ підпису лежить поза репозиторієм: KEYS=/шлях/до/ключів
set -e; : "${KEYS:?вкажи KEYS}"; unset JAVA_TOOL_OPTIONS _JAVA_OPTIONS; cd "$(dirname "$0")"
J=/usr/lib/android-sdk/platforms/android-23/android.jar; B=build; rm -rf $B; mkdir -p $B/c $B/gen $B/stub; JH=$(ls -d /usr/lib/jvm/java-17*amd64)
aapt package -f -m -J $B/gen -M AndroidManifest.xml -S res -I $J
$JH/bin/javac -encoding UTF-8 -nowarn -source 8 -target 8 -Xlint:-options -bootclasspath $J -d $B/stub $(find stubs -name '*.java')
$JH/bin/javac -encoding UTF-8 -nowarn -source 8 -target 8 -Xlint:-options -bootclasspath $J:$B/stub -d $B/c $(find src $B/gen -name '*.java')
dalvik-exchange --dex --output=$B/classes.dex $B/c
aapt package -f -M AndroidManifest.xml -S res -A assets -I $J -F $B/u.apk; (cd $B && aapt add u.apk classes.dex >/dev/null)
zipalign -f 4 $B/u.apk $B/a.apk
apksigner sign --ks "$KEYS"/hodynka.p12 --ks-pass file:"$KEYS"/hodynka.pass --min-sdk-version 24 --out ../Hodynka.apk $B/a.apk
apksigner verify --min-sdk-version 24 --verbose ../Hodynka.apk | head -4; ls -l ../Hodynka.apk
