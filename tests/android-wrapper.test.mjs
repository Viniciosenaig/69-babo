import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=f=>readFileSync(new URL('../'+f,import.meta.url),'utf8');
const java=read('android/src/br/com/babo69/homologacao/MainActivity.java'), manifest=read('android/AndroidManifest.xml'),build=read('android/build-test-apk.sh');
test('Android test wrapper isolates application ID and forbids cleartext and device backup',()=>{
 assert.match(manifest,/package="br\.com\.babo69\.homologacao"/);
 assert.match(manifest,/android:usesCleartextTraffic="false"/);
 assert.match(manifest,/android:allowBackup="false"/);
 assert.doesNotMatch(manifest,/READ_EXTERNAL_STORAGE|WRITE_EXTERNAL_STORAGE|ACCESS_FINE_LOCATION|BILLING/);
});
test('webview does not expose a native bridge, arbitrary origin camera, file URLs or TLS bypass',()=>{
 assert.match(java,/setAllowFileAccess\(false\)/);assert.match(java,/setAllowContentAccess\(false\)/);
 assert.match(java,/MIXED_CONTENT_NEVER_ALLOW/);assert.match(java,/h\.cancel\(\)/);
 assert.match(java,/trusted\(req\.getOrigin\(\)\)/);assert.match(java,/pageEpoch==permissionEpoch/);
 assert.doesNotMatch(java,/addJavascriptInterface|\.proceed\(\)|setWebContentsDebuggingEnabled\(true\)/);
});
test('test signing uses disposable key and verifies APK without exporting the key',()=>{
 assert.match(build,/mktemp -d/);assert.match(build,/trap 'rm -rf "\$TMP"'/);
 assert.match(build,/test-key\.jks/);assert.match(build,/apksigner" verify/);
 assert.match(build,/sha256sum/);assert.match(read('.assetsignore'),/^android\/\*\*/m);
});
