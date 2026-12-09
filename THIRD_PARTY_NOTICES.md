# 第三方元件

打包後的外掛（`addon/content/zbp.js`）包含以下開源元件：

| 元件 | 版本 | 授權 | 網址 |
|---|---|---|---|
| PDF.js（pdfjs-dist，legacy build） | 4.10.38 | Apache-2.0 | https://github.com/mozilla/pdf.js |
| pdf-lib | 1.17.1 | MIT | https://github.com/Hopding/pdf-lib |
| @pdf-lib/fontkit | 1.1.1 | MIT | https://github.com/Hopding/fontkit |
| pako | 1.0.11 | MIT AND Zlib | https://github.com/nodeca/pako |

PDF.js 依 Apache License 2.0 授權：http://www.apache.org/licenses/LICENSE-2.0

外掛執行時會使用你電腦上已安裝的中文字型（例如微軟正黑體、蘋方），字型本身不包含在外掛裡。
