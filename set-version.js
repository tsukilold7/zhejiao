// 把 package.json 的 version 写入 android 原生工程 versionName（以后改版本只需改 package.json）
const fs = require('fs');
const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
const path = 'android/app/build.gradle';
let s = fs.readFileSync(path, 'utf8');
if (/versionName\s+"/.test(s)) {
  s = s.replace(/versionName\s+"[^"]*"/, `versionName "${pkg.version}"`);
} else {
  s = s.replace(/(defaultConfig\s*\{)/, `$1\n        versionName "${pkg.version}"`);
}
fs.writeFileSync(path, s);
console.log('✓ 原生版本号已设为 ' + pkg.version);
