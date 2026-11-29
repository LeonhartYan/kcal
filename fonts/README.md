# 字体

这里的字体文件都是开源字体的子集，随应用一起本地加载，不依赖外网。两款都按 SIL Open Font License 1.1 授权，可以自由使用和再分发。

- `InterNum-Black.woff`、`InterNum-Bold.woff`：Inter 的数字子集（只含 0–9 和数字用的标点），用于数据数字
- `Lora-latin.woff`：Lora 的拉丁字母子集（可变字重），用于英文的标题和粗体

中文标题和粗体用霞鹜文楷 TC（LXGW WenKai TC），这款字体文件很大，没有放进仓库，由 Google Fonts 按需分片加载，加载过的分片会被缓存。想完全本地化，把字体文件放进这个文件夹再改 `index.html` 里的引用即可。

## Inter

- Copyright 2016 The Inter Project Authors
- 许可：This Font Software is licensed under the SIL Open Font License, Version 1.1. This license is available with a FAQ at: http://scripts.sil.org/OFL
- http://scripts.sil.org/OFL

## Lora

- Copyright 2011 The Lora Project Authors (https://github.com/cyrealtype/Lora-Cyrillic), with Reserved Font Name "Lora".
- 许可：SIL Open Font License 1.1
- https://scripts.sil.org/OFL
