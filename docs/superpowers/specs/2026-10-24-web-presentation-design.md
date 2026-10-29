# 网站接入桌面部件外观

用户现已要求网站同步新桌面功能，覆盖此前“交给Claude”的边界。继续使用已部署的工作台布局和Cloudflare免费网址；不新建站点、不迁移框架、不购买域名、不操作原版cc-haha数据。网页PR #10仍未合并，因此在独立目录结合f1826c6网页与main的d190c11桌面代码，保留原目录和两个分支。

## 方案与范围

沿用已有单一主题合约，工坊增加「部件」编辑区，展示已在桌面实现的frame、材质、阅读排版、密度、聊天背景和焦点设置；不另造一套网页专用主题格式。网站预览继续明确标记界面示意。

只增加新编辑区而不接预览/导出，会造成保存后无效果；只保留JSON入口也不能让普通用户DIY。因此采用图形控件与受校验CSS编辑并存、贯通全链路的接入，保留现有首页和工作台风格。用户已要求直接同步已设计功能，此处记录实现选择，不另增重复审批。

## 工坊

- 新页签 parts（部件），与现有阶段导航、键盘、专注模式和手机布局集成。
- 控件ID：presentationFrame、presentationMaterial、presentationStrength、presentationFont、presentationTextSize、presentationCodeSize、presentationLineHeight、presentationDensity、presentationWorkMode、presentationFocus。范围和选项使用引擎Presentation合约，不增加运行依赖。
- 图形控件即时更新有效主题并进入撤销/重做和自动草稿；未显式修改的主题按现有profile默认。选择新小类从其新配方开始，保留背景/配色/图片资源，可撤销。
- CSS编辑器componentCss，按钮applyComponentCss，状态componentCssStatus，恢复resetPresentation。原始CSS文本（最长8192）作为草稿保存，只有通过parseComponentCss且点击应用才影响预览。未应用或无效CSS明确提示并阻止下载/复制/投稿，不能静默导出旧值；清除或应用后恢复操作。
- 恢复主题/配方可撤销；更新其他控件或切语言/场景不得抹掉正在编辑的CSS。错误以文本输出，不能执行作者内容。
- JSON/ZIP/草稿/以此制作导入保留完整presentation，旧包不带该字段仍可用。已应用CSS和未应用文本分开保存。

## 统一预览

- 共享paintPreview增加presentation、variant选项；默认从profile取完整组合。首页、卡片、作品页、投稿预览、工坊都传递同一数据。
- 使用引擎buildPresentationCss及compileComponentCss；编译后仅将固定受控html根重定向到每个预览的独立安全ID。作者仍不能提供真实DOM选择器。样式不进入网站导航或其他预览，light/dark对应真实预览明暗。
- 预览使用现有cc-*部件适配器，对代码文本、段落、项目标签/选中会话、材质与角饰实际生效。背景模式与自动焦点复用本地像素分析，并检查异步结果和切换；失败时保留主题焦点与阅读地板。
- 独立样式跟随预览生命周期，重复绘制不无限增style/监听器；卸载或切换原样清理旧效果。

## 服务端与目录

构建catalog、服务端inspection summary、public theme payload增加可选presentation；旧summary继续以null回退。已有manifest/ZIP/CSS校验不放宽，不改数据库结构、不重新写用户作品。新主题投稿后，作者/审核预览和公开作品使用相同设置。

## 验收与上线

1. 引擎/服务端主题往返，合法CSS保留，无效CSS整包拒绝，公开返回不丢字段，旧主题兼容。
2. 工坊中图形控件、CSS应用/拒绝、未应用阻止导出、草稿重开、撤销重做、ZIP重新导入、以此制作，均检验最终主题值与实际computed style。
3. 同屏预览隔离、中英390px与桌面、两种明暗/首页聊天审阅、无横向溢出、CSS校验错误可读，保留既有网站179项与工作台检查。
4. Node24运行全量npm test、类型检查；独立审查后推送至现有codex/site-workbench（仅快进，远端变化时停下核对，不强推）。更新PR #10说明，不自动合并。
5. 按已有授权部署当前验证版本，复用R2/D1/Worker/密钥及免费workers.dev；不采集凭据，GitHub OAuth现状保持。线上读取静态资源逐字节核对，并做匿名预览/导入导出冒烟，不写真实用户内容。
