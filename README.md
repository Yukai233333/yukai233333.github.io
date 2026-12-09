# Yukai Qi — 个人主页

纯静态单页网站（HTML + CSS + 原生 JS），无需构建，直接部署到 GitHub Pages 即可。

版式参考了学术圈最常用的 [Jon Barron 模板](https://github.com/jonbarron/jonbarron_website)（3.7k stars，作者写明 "Feel free to clone this code"；ALOHA 作者 Tony Zhao 等很多机器人方向学生的主页都用它）：Lato 字体、蓝色链接 + 橙色悬停、浅黄色高亮代表作、缩略图悬停播放视频、`/` 分隔的链接行、页脚注明模板来源。

## 目录结构

```
index.html              全部内容（按 section 分块，带注释）
assets/
  css/style.css         样式；颜色变量在文件顶部（浅色 / 深色两套）
  js/main.js            交互：悬停播放视频、视频灯箱、details / bibtex 展开、项目详情弹窗、深浅色切换、按需加载仿真
  sim/                  首页的 MuJoCo 灵巧手抓取演示（见下文）
  media/                视频与封面
  img/                  方法图；个人照片：yukai-qi-cover-1200/2000.webp（页面顶部的横幅裁切）与 yukai-qi.webp（点横幅时在灯箱里打开的完整照片）；og.jpg（分享到 LinkedIn / 微信时的预览图）
  fonts/                Lato（自托管，国内也能正常显示）
  vendor/               BiggerPicture 灯箱（MIT）
  Yukai_Qi_CV.pdf       简历
```

## 正在做的工作（Whole-Body Dexterous Grasping）的视频

| 文件 | 用途 |
|---|---|
| `media/dexgrasp-cover.webp` | 封面：视频开头那张标题卡（第 2 秒，标题已完全淡入；第 0 帧是空白渐变） |
| `media/dexgrasp-preview.mp4` | 鼠标悬停时播放的 15 秒预览（从 7.2 秒的机器人画面开始，跳过标题卡），1.8 MB |
| `media/dexgrasp.mp4` | 点击后在灯箱里播放的完整 1:48 原视频（H.264、60 fps，已是边下边播格式），21 MB |

想换封面：用任意一帧另存为 `assets/media/dexgrasp-cover.webp`（同名覆盖即可）。装了 ffmpeg 的话：

```bash
ffmpeg -ss 2 -i 原视频.mp4 -frames:v 1 -q:v 90 assets/media/dexgrasp-cover.webp
```

## Armlab（ROB 550）项目的视频

两段比赛视频（微信发来的竖屏手机视频）倍速后剪辑：

| 文件 | 用途 |
|---|---|
| `media/armlab.mp4` | 项目弹窗里的竖屏视频（576×1024，51 秒，10 MB）：先放码彩虹顺序那段（8 倍速，去掉开头 6 秒晃动），停 0.5 秒，淡入叠高塔那段（3 倍速），结尾停 1 秒；右上角标了倍速 |
| `media/armlab.webp` | 上面视频的第一帧，弹窗加载时显示 |
| `media/armlab-preview.mp4` | 卡片悬停预览（16:9，960×540，26 秒，3.2 MB）：两段并排同时播放，倍速同上 |
| `media/armlab-preview.webp` | 卡片缩略图：预览的最后一帧（两段都完成时） |

项目介绍文字是按视频内容写的，`index.html` 里 `p-armlab` 模板有个 TODO：可以补上你负责的部分（标定、方块检测、运动学等）和比赛名次。

## UMR 论文的真机视频

`media/umr-real.mp4`：面试自我介绍 PPT（`lab/UMich_Interview_Self-Intro_compressedvideo_1.pptx`）里全部 5 段 G1 真机视频拼成的一段，43 秒，1280×720、30 fps、H.264，段与段之间 0.4 秒淡入淡出，已是边下边播格式，10.7 MB。悬停预览和灯箱都用它；缩略图仍是 `umr-handover.webp`（递罐子那一刻），`umr-real.webp` 是视频第一帧，灯箱加载时显示。

| 时间 | 内容 | PPT 里的原文件（`ppt/media/`） |
|---|---|---|
| 0:00 | 抓起易拉罐递给人 | `media5.mp4` |
| 0:11 | 拿起瓶子 | `media4.mp4` |
| 0:24 | 抓碗 | `media9.mp4` |
| 0:30 | 多物体：托盘 | `media8.mp4` |
| 0:37 | 多物体：两台并排 | `media7.mp4` |

## 首页的 MuJoCo 抓取演示

首页右侧是一个真实的物理仿真：MuJoCo 4.0 官方 WebAssembly 版在浏览器里实时运行，Shadow Hand 从桌上抓起小球、方块和罐子。点物体抓取、点桌面放下（会自动挪到不挨着其他物体的位置）、拖动旋转视角；访客停手 7 秒后，手会自己做 pick-and-place。

```
assets/sim/
  grasp-widget.js       渲染与交互（three.js 直接用 MuJoCo 编译后的 mesh 数据建模，每帧同步 geom 位姿）
  grasp-core.js         抓取控制：前臂由 mocap 目标点拉着平滑移动；手指用模型自带的位置执行器开合
  three.min.js          three.js r187 的精简打包（只含用到的类，137 KB gzip）
  mujoco/               MuJoCo 4.0.0 官方 WebAssembly 构建（@mujoco/mujoco，单线程版，不需要特殊服务器头）
  shadow_hand/          MuJoCo Menagerie 的 Shadow Hand E3M5 + 场景文件 grasp_scene.xml
  poster.webp           加载完成前显示的静态图（与仿真第一帧一致）
```

- **纯物理抓取**：物体完全靠手指和手掌的接触力（摩擦）拿住，没有任何把物体固定在手上的约束。
- **前臂的驱动方式（关键）**：前臂不是直接移动的 mocap 体，而是一个自由刚体，用 weld 约束拉向不可见的 mocap 目标点 `rh_target`；手上各个 body 开了重力补偿。原因：mocap 体每步是被"瞬移"的、没有速度，而 MuJoCo 的摩擦只作用在速度上，所以手往上提时摩擦带不动物体——之前纯物理抓取总在提起时滑脱就是这个原因。换成这种驱动后，同一套抓取参数从约 2/9 变成 9/9。
- **抓取动作**：手掌从上方压到物体上，手指包住前侧，拇指从后面合拢。闭合是接触感知的：每根手指单独前进，一碰到东西（执行器跟不上目标）就停，全部到位后再一起收紧。
- **避让**：每次抓取或放下前，手会在 ±69° 范围内选一个朝向，让手的投影避开其他物体；移动时抬高到所有物体上方。放下时降到物体碰到桌面再松手。被碰倒或推出桌面的物体 2 秒后放回原位附近。
- **交互**：手正在忙时的点击不会丢：手还在伸向别的物体时会改去抓你点的那个；正在搬运时会改放到你点的位置；其余情况排队，等手空下来再做（手里有东西就先就近放下）。
- **测试**（Node 里无头运行同一份代码）：
  - 从初始位置附近（±2 cm）抓取—保持—放下 9/9；
  - 单个物体放在桌面 5×5 网格各处（方块再加 3 种朝向）125/125；
  - 放下后立稳 32/32；
  - 随机自动演示 6 段 × 240 秒：145/146 次抓取成功，失败时手只是空着抬起来、再去抓别的；
  - 物理参数扰动（物体质量 ×0.7 / ×1.3、摩擦 ×1.15）都是 9/9；摩擦降到 ×0.85 时小球抓不住（方块和罐子不受影响）。
  - 浏览器：无头 Chrome 实时运行，软件渲染下也有约 48 fps；仿真本身每帧约 0.8 ms；控制台无报错。
- **物体与布局**：三个物体的初始位置拉开了（罐子在左、方块居中、小球在右），手从默认朝向就能直接抓到；方块按实木的密度设成 100 g（太轻时会被先碰到它的指尖推走）。
- **加载策略**：桌面端在页面加载完后自动开始下载（WASM 约 2.5 MB gzip + 模型 3.3 MB）；手机、省流量模式、"减少动态效果"时显示"Run the simulation"按钮，点了才加载；不支持 WebGL / WebAssembly 的浏览器只显示静态图。
- **改物体**：编辑 `shadow_hand/grasp_scene.xml` 里的 `ball` / `block` / `can`，同时改 `grasp-core.js` 里 `OBJECTS` 的 `half`（半高）和 `r`（水平半径）。
- **改抓取参数**：`grasp-core.js` 顶部的 `DEFAULTS`。
- **改视角**：`grasp-widget.js` 里的 `view`。

## 常改的地方（都在 `index.html`）

| 想改什么 | 在哪里 |
|---|---|
| 论文状态（UMR 转投的会议定了、RSS 2027 出结果后改） | 搜 `paper-venue` |
| RSS 2027 论文换上图片或视频 | 搜 `search-grasp`：把占位的 `paper-badge` 换成和上面论文一样的 `<a class="thumb">` |
| 加 Google Scholar / GitHub | 搜 `TODO: add these once the profiles exist`，取消注释并填链接 |
| 加中文名 | 搜 `Optional: add your Chinese name` |
| AdaPT 的 BibTeX | 搜 `adapt-bib`，换成 arXiv 官方版（作者全名） |
| 哪些条目高亮（浅黄底） | 给 `<article class="paper">` 加或去掉 `highlighted` |
| News | 搜 `News`，按同样格式加 `<li>` |
| 灯箱里的视频与说明 | 文件末尾 `<template id="g-…">` |
| 项目详情弹窗内容 | 文件末尾 `<template id="p-…">` |
| 更换简历 | 直接覆盖 `assets/Yukai_Qi_CV.pdf`（简历的 LaTeX 源码在 Overleaf；2026-12 版本的副本在网站文件夹旁边的 `resume-2026-12/main.tex`） |
| 更换照片 | 横幅是 3:1 的裁切：覆盖 `assets/img/yukai-qi-cover-1200.webp` 和 `-2000.webp`（宽 1200 / 2000 px）；点横幅打开的完整照片是 `assets/img/yukai-qi.webp`，尺寸变了就改 `index.html` 里 `class="cover"` 链接的 `data-w` / `data-h`。手机上横幅变成 16:10，人物的位置在 `style.css` 里 `.cover img` 的 `object-position` 调 |

## 本地预览

```bash
npx serve .
```

## 部署到 GitHub Pages

网站发布在 GitHub 仓库 [Yukai233333/yukai233333.github.io](https://github.com/Yukai233333/yukai233333.github.io)（分支 `main`），网址 https://yukai233333.github.io/ 。本文件夹就是这个仓库的本地副本。仓库名必须是全小写的 `yukai233333.github.io`，网站才会放在根地址（GitHub 规定：用户名里有大写字母时，仓库名里要写成小写）。

2026 年 12 月之前仓库叫 `PersonalWebpage`，网址是 `https://yukai233333.github.io/PersonalWebpage/`。GitHub 不会替改名后的仓库转发旧网址，所以由 `404.html` 来转：GitHub Pages 遇到找不到的地址都会显示这个页面，它把 `/PersonalWebpage/...` 开头的地址跳到新网址的同一页，其他地址显示“页面不存在”。

`.nojekyll` 让 GitHub 原样发布文件，不做 Jekyll 处理；`.gitattributes` 让 git 不改换行符，发布的文件和本地测试的完全一样。

以后改了内容，在本文件夹里运行下面这行，一两分钟后网站就会更新：

```bash
git add -A && git commit -m "说明改了什么" && git push
```

Pages 的设置在仓库 Settings → Pages：Source 是 Deploy from a branch，分支 `main`，目录 `/ (root)`。

### 现在是“不公开”阶段

网站能通过网址打开，但 `index.html` 里有一行 `<meta name="robots" content="noindex, nofollow">`，让搜索引擎不收录、不顺着链接爬。注意这不是真正的私密：知道或猜到网址的人都能打开，免费账号的仓库也是公开的。

**正式公开时：**
1. 删掉上面那行 `robots`
2. 把 `og:image` 改成绝对地址 `https://yukai233333.github.io/assets/img/og.jpg`，分享链接时才会显示预览图
3. 考虑一下 `assets/Yukai_Qi_CV.pdf` 里的电话号码要不要保留
4. 提交并推送

## 第三方组件与许可

| 组件 | 用途 | 许可 |
|---|---|---|
| [Jon Barron's website](https://github.com/jonbarron/jonbarron_website) | 版式与配色参考（代码为重写，页脚已注明） | 作者允许自由复用 |
| [MuJoCo](https://github.com/google-deepmind/mujoco) 4.0.0（`@mujoco/mujoco`） | 浏览器内物理仿真 | Apache-2.0（`assets/sim/mujoco/LICENSE`） |
| [MuJoCo Menagerie](https://github.com/google-deepmind/mujoco_menagerie) Shadow Hand E3M5 | 灵巧手模型（前臂改为由 mocap 目标点经 weld 拉动的自由刚体，并加了重力补偿，文件头已注明） | Apache-2.0（`assets/sim/shadow_hand/LICENSE`） |
| [three.js](https://threejs.org) r187 | WebGL 渲染 | MIT（许可头保留在 `three.min.js` 里） |
| [BiggerPicture](https://github.com/henrygd/bigger-picture) 1.1 | 视频 / 图片灯箱 | MIT |
| [Lucide](https://lucide.dev) | 三个图标（太阳 / 月亮 / 关闭），内联在 index.html | ISC |
| Lato（via [Fontsource](https://fontsource.org)） | 字体 | SIL OFL 1.1 |
