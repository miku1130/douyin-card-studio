先写 DESIGN.md：视觉方向（Surface、构图、色彩和记忆点）、素材计划、卡面与语义色、落地页、视觉交接契约 JSON（surface、mode、assets、states）。先验代表图，再扩展清单。横图 1536×864 或 2560×1440 不透明；主体原生透明 PNG/WebP；图标 512 或 1024 正方形；封面留到 S5。逐张在明暗底看主体、乱码、重影、朝向和边缘，失败最多三轮。

工程 .tmp 内放原创或获授权的源文件。作品账本 assets.json 为数组，逐项包含 id、role（banner/subject/icon/bgm/sfx）、file（工程相对路径）、owner、review、size、transparent、sourceSha256、url、location（回填的工程相对文件或 meta.icon）。先用 inspect --file 检测，按住或拖动另列 loop:true 拟音。拟音 44.1kHz 单声道，峰值不高于 -1dBFS，记录时长，复听首尾。transfer 串行转存后核对并回填源码；背景与宿主配乐写 feed。不得上传清单外资源。
