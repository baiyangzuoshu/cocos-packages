# cocos-packages

为 Cocos Creator 2.4.x 编写的编辑器插件集合。

## 通用安装

1. 关闭 Cocos Creator。
2. 将需要的插件目录复制到项目的 `packages/` 目录，例如：

   ```text
   <项目目录>/packages/Resource Audit
   ```

3. 重新打开项目，从编辑器顶部的扩展菜单进入对应插件。

## 插件

### Cocos Package Obfuscator

复制指定插件目录，并使用安全默认配置混淆其中的 JavaScript 文件；其他文件保持原样。

安装：

1. 将 `Cocos Package Obfuscator` 复制到项目的 `packages/` 目录。
2. 在插件目录执行 `npm install`，安装 `javascript-obfuscator`。
3. 重启 Cocos Creator。

使用：

1. 从扩展菜单打开 **Cocos Package Obfuscator**。
2. 选择源插件目录和输出目录。
3. 优先使用 **Safe preset**，按需调整保留名称等选项。
4. 点击 **Obfuscate**，完成后测试输出插件是否能正常加载和运行。

### Cocos Realtime Tree

在 Web 预览或构建中实时查看节点树、组件详情和节点状态，并提供设备与网络模拟功能。

安装：将 `Cocos Realtime Tree` 复制到项目的 `packages/` 目录并重启 Cocos Creator。

使用：

1. 启动项目的 Web 预览。
2. 从扩展菜单打开 **Cocos Realtime Tree**。
3. 确认预览地址，点击 **Open**，再点击 **Inject**。
4. 在节点树中搜索或选择节点，查看组件详情；需要时可调整设备尺寸、网络模式和自动刷新间隔。

### Memory Leak Inspector

为 Cocos Creator 2.4 Web 预览创建运行时内存快照，通过快照差异辅助排查内存泄漏。

安装：将 `Memory Leak Inspector` 复制到项目的 `packages/` 目录并重启 Cocos Creator。

使用：

1. 启动项目的 Web 预览。
2. 从扩展菜单打开 **Memory Leak Inspector**，确认预览地址后点击 **Open**。
3. 在操作游戏前点击 **Snapshot A**。
4. 执行需要检查的进入、退出或资源释放操作，再点击 **Snapshot B**。
5. 查看 JS Heap、缓存资源、节点、组件和引用计数的差异。

### Resource Audit

只读扫描项目资源，检查疑似未使用资源、大文件和重复文件，不会自动删除资源。

安装：将 `Resource Audit` 复制到项目的 `packages/` 目录并重启 Cocos Creator。

使用：

1. 从扩展菜单打开 **Resource Audit**。
2. 设置大文件阈值并点击 **重新扫描**。
3. 分别查看空闲资源、超大文件和重复文件。
4. 使用搜索过滤结果；删除资源前应在项目中人工确认引用关系。

### Resource Profiler

采集运行时资源快照，查看资源引用计数、内存估算及释放前后的变化。

安装：将 `Resource Profiler` 复制到项目的 `packages/` 目录并重启 Cocos Creator。

使用：

1. 启动项目的 Web 预览。
2. 从扩展菜单打开 **Resource Profiler**，确认预览地址后点击 **Open**。
3. 点击 **Refresh** 查看当前资源，也可使用类型、引用计数和名称过滤。
4. 依次采集 **Snapshot A** 和 **Snapshot B**，点击 **Compare** 查看资源变化。
5. 可使用暂停、恢复、诊断、设备尺寸模拟和日志工具辅助定位问题。

### Scene Tabs

在 Cocos Creator 2.4 编辑器中为场景和 Prefab 提供页签式切换。

安装：将 `Scene Tabs` 复制到项目的 `packages/` 目录并重启 Cocos Creator。

使用：

1. 插件加载后会在场景编辑区域顶部自动添加页签栏。
2. 打开场景或进入 Prefab 编辑模式时，对应页签会自动记录。
3. 点击页签切换场景或 Prefab，点击页签关闭按钮移除记录。
4. 页签状态保存在项目的 `local/scene-tabs.json`。
