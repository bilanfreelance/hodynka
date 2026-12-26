#!/bin/bash
# Збірка APK без Android SDK: інструменти й Firebase завантажує build.gradle.
# KEYS=/тека з hodynka.p12, hodynka.pass і firebase.xml (лежать поза репозиторієм)
set -e; : "${KEYS:?вкажи KEYS}"; cd "$(dirname "$0")"; B=build; L=$B/libs
[ -d $L/app ] || gradle -q --project-cache-dir /tmp/hodynka-gradle libs
unset JAVA_TOOL_OPTIONS _JAVA_OPTIONS; JB=$(ls -d /usr/lib/jvm/java-21*amd64 | head -1)/bin; SDK=$(ls "$PWD"/$L/sdk/*.jar)
for d in w c gen res x; do [ ! -d $B/$d ] || find $B/$d -mindepth 1 -delete; mkdir -p $B/$d; done
unzip -qo $L/aapt2/*.jar aapt2 -d $B/x; A=$B/x/aapt2; chmod +x $A

# бібліотеки: класи, ресурси, маніфести, правила стиснення
CP=""; MF=""; RES=""; PKG=""; PRO="--pg-conf rules.pro"
for f in $L/app/*; do n=$(basename "$f" | sed 's/\.[a-z]*$//'); d=$B/w/$n
  case $f in
    *.jar) CP="$CP $f";;
    *.aar) mkdir -p $d; unzip -qo "$f" -d $d; [ ! -f $d/classes.jar ] || CP="$CP $d/classes.jar"
      MF="$MF:$d/AndroidManifest.xml"; [ ! -s $d/proguard.txt ] || PRO="$PRO --pg-conf $d/proguard.txt"
      p=$(grep -o 'package="[^"]*"' $d/AndroidManifest.xml | head -1 | cut -d'"' -f2); PKG="$PKG:$p"
      if [ -d $d/res ] && [ -n "$(find $d/res -type f)" ]; then $A compile --dir $d/res -o $B/res/$n.zip; RES="$RES $B/res/$n.zip"; fi;;
  esac
done
mkdir -p $B/own/values; cp "$KEYS"/firebase.xml $B/own/values/; $A compile --dir $B/own -o $B/res/zz-keys.zip; $A compile --dir res -o $B/res/zz-app.zip
$JB/java -cp "$L/merger/*" com.android.manifmerger.Merger --main AndroidManifest.xml --libs "${MF#:}" --out $B/AndroidManifest.xml --property PACKAGE=site.bilandesign.hodynka --property MIN_SDK_VERSION=24 --property TARGET_SDK_VERSION=34 --log WARNING
$A link -I $SDK --manifest $B/AndroidManifest.xml --java $B/gen --proguard $B/aapt.pro --extra-packages "${PKG#:}" --auto-add-overlay --min-sdk-version 24 --target-sdk-version 34 -A assets -o $B/u.apk $(for r in $RES $B/res/zz-app.zip $B/res/zz-keys.zip; do echo "-R $r"; done)
$JB/javac -encoding UTF-8 -nowarn --release 8 -Xlint:-options -cp "$SDK:$(echo $CP | tr ' ' ':')" -d $B/c $(find src $B/gen -name '*.java')
(cd $B/c && $JB/jar cf ../app.jar .); mkdir -p $B/dex
$JB/java -Xmx3g -cp $L/r8/*.jar com.android.tools.r8.R8 --release --min-api 24 --lib ${JB%/bin} --lib $SDK $PRO --pg-conf $B/aapt.pro --output $B/dex $B/app.jar $CP >$B/r8.log 2>&1 || { tail -30 $B/r8.log; exit 1; }
for x in MainActivity NewsJob Push Cleaned; do grep -q "Lsite/bilandesign/hodynka/$x;" $B/dex/classes.dex || { echo "немає класу $x"; exit 1; }; done
(cd $B/dex && zip -q -X ../u.apk classes*.dex)
zipalign -f 4 $B/u.apk $B/a.apk
apksigner sign --ks "$KEYS"/hodynka.p12 --ks-pass file:"$KEYS"/hodynka.pass --min-sdk-version 24 --out ../Hodynka.apk $B/a.apk
apksigner verify --min-sdk-version 24 --verbose ../Hodynka.apk | head -4; ls -l ../Hodynka.apk
