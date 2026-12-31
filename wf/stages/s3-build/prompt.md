先写失败断言，再做一个核心交互并截图自检，最后扩展。opencard 卡面只用 onClick/onTap；禁用触摸移动、指针移动、长按、Swiper、Slider。唯一入口进 pages/index/index，带参或存储接续状态，双端共用参数、索引与素材。在 343×300、343×436、370×442 检查提示、主体和操作。

Taro 落地页采用 Canvas 2D、触摸、音频、振动与节流存档（间隔至少 500ms）。切后台暂停，恢复不跳步。除长文外一屏完成。禁止 WebView、iframe、外站、第三方接口、data: 或本地素材地址；不要手改 scripts 或依赖清单。清理调试入口。记录 performance-report.md：同条件前后 P95 原始回调间隔、drawImage 峰值、对象池和音频上限，未采集的明示。核对同步范围后直接 push、verify，再执行门禁。
