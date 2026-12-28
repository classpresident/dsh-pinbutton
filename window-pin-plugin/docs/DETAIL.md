# 窗口置顶按钮 / Always-on-top window button

在 DeepSeek Harness 桌面客户端的 Windows 标题栏右侧添加一个小图钉按钮，位置紧邻原生的最小化、最大化和关闭按钮。

Adds a small pushpin button at the right of the DeepSeek Harness Windows titlebar, immediately beside the native minimize, maximize, and close controls.

## 行为 / Behavior

- 单击图钉：将当前 DeepSeek Harness 主窗口设为始终显示在其他窗口之上。
- 再次单击：取消置顶。
- 置顶时图钉以主题强调色填充；按钮获得键盘焦点时会显示焦点框。
- 悬停提示为“置顶”或“取消置顶”，并带有对应的无障碍名称与 `aria-pressed` 状态。
- 标题栏按钮区域可随窗口缩放和窗口控件布局变化而自动重新定位；进入原生全屏时隐藏。
- 该功能只适用于 Windows 桌面客户端；普通浏览器中的 DSH Web 页面不显示该按钮。

## 技术说明 / Notes

按钮由 DSH 客户端插件挂载到 `shell.overlay`，不会修改应用安装包或覆盖其他界面。它通过 DSH 本机回环 WebServer 的已认证端点，在 Host 进程内使用 DSH 自带的 Koffi/Win32 `SetWindowPos` 切换窗口的置顶标志。接口只操作 DeepSeek Harness 主窗口，不移动、不缩放，也不激活窗口。

每次应用重启后窗口默认不置顶，与 Windows 客户端的普通窗口行为一致。
