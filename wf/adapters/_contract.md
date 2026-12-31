# 平台适配器

`index.mjs` 导出 `discover()`、`inspect(work)`、`admission(topic)`、`execute(work, capability, options)`、`material(url)`。核心只消费规范化数据。扫描返回唯一绑定，检查返回工程事实，准入返回分类和风险。调用结果为 `{ok, data, error?:{code,message,hint}}`。适配器必须先投影允许的字段；仅本次终端可显示的信息经 `privateOutput` 返回，禁止归档。

只读能力：`upgradeCheck`、`project.status`（含 runtime 选项）、`meta.read`、`channel`、`review.status`、`review.watch`、`task.status`、`metrics`、`logs`、`domain.list`、`privacy.get`、`cloud.status`。

受控能力：`project.createBlank`、`project.pull`、`project.attach`、`project.rename`、`sync.push`、`verify`、`browser.open/shot/read/act/console/close`、`preview`、`assets.transfer/buildBackground`、`meta.write`、`cover.inspect/anchor/guide/inspectCandidate/save`、`precheck`、`submit`（`awaiting_confirmation` 交由创作者本人完成确认和安全验证，禁止代点或重发）、`review.withdraw`、`task.now/cancel`、`share`、`meta.write`（可见性）。

`project.status` 返回 `projectId, changed[], deleted[], conflicts[], pendingCommit`；`channel` 返回 `codeVersion, commitId, channel, canSubmit, canConfirm, blocking[], needsPrecheck`；`review.status` 返回 `submissions[], inFlight, online, onlineIssue`；`meta.read` 返回 `title, summary, aliases, tags, icon, cover, coverEditable, visibility, workStatus, association, fingerprint`。不可用字段不可伪造。测试替身仅在测试中注入。
