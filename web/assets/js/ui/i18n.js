/**
 * Every string the page shows, in English and in Chinese, and the small
 * dictionary that serves them.
 *
 * The language lives in memory only, like every other setting on this page:
 * it is guessed from the browser on load, the header button switches it, and
 * a refresh starts over from the guess. Nothing is stored anywhere.
 *
 * The lower layers of the page (protocol, qr) do not import this module:
 * they return keys such as `pass.issue.weak`, and the interface translates.
 */

export const STRINGS = Object.freeze({
  // --- document and shell -----------------------------------------------------

  'doc.title': {
    en: 'Heliograph · Air-gapped QR transfer',
    zh: '隔空传码 · 用二维码跨过网络隔离',
  },
  'brand.name': {
    en: 'Heliograph',
    zh: '隔空传码',
  },
  'brand.tag': {
    en: 'AIR-GAPPED',
    zh: 'HELIOGRAPH',
  },
  'brand.homeTitle': {
    en: 'Back to the start (the page does not reload)',
    zh: '返回首页（不会刷新页面）',
  },
  'brand.homeAria': {
    en: 'Heliograph, back to the start',
    zh: '隔空传码，返回首页',
  },
  'top.actions': {
    en: 'Global actions',
    zh: '全局操作',
  },
  'top.staging': {
    en: 'Staging',
    zh: '暂留区',
  },
  'top.stagingTitle': {
    en: 'Staging area: what has been received and can be forwarded',
    zh: '暂留区：已接收、可继续转发的内容',
  },
  'top.settings': {
    en: 'Settings',
    zh: '设置',
  },
  'top.wipe': {
    en: 'Wipe',
    zh: '清空',
  },
  'top.wipeTitle': {
    en: 'Destroy everything on this page right now',
    zh: '立即销毁页面内的全部内容',
  },
  // The label names the language the button switches to, so the entries cross over.
  'top.language': {
    en: '中文',
    zh: 'EN',
  },
  'top.languageTitle': {
    en: '切换到中文',
    zh: 'Switch to English',
  },

  // --- status line ------------------------------------------------------------

  'status.insecure': {
    en: 'Insecure context: open this page over localhost or HTTPS, or the browser will not allow the camera',
    zh: '非安全上下文：请通过 localhost 或 HTTPS 访问，否则浏览器不允许使用摄像头',
  },
  'status.noCamera': {
    en: 'This browser cannot use a camera; reading codes from images still works',
    zh: '当前浏览器不支持调用摄像头，可用图片识别',
  },
  'status.ok': {
    en: 'Secure context · camera available',
    zh: '安全上下文 · 摄像头可用',
  },
  'status.memory': {
    en: 'Content is processed in memory only',
    zh: '内容只在内存中处理',
  },
  'status.volatile': {
    en: 'Refreshing or closing the page destroys it',
    zh: '刷新或关闭页面即销毁',
  },

  // --- shared actions and words -------------------------------------------------

  'act.confirm': {
    en: 'Confirm',
    zh: '确认',
  },
  'act.cancel': {
    en: 'Cancel',
    zh: '取消',
  },
  'act.close': {
    en: 'Close',
    zh: '关闭',
  },
  'act.back': {
    en: 'Back',
    zh: '返回',
  },
  'act.show': {
    en: 'Show',
    zh: '显示',
  },
  'act.hide': {
    en: 'Hide',
    zh: '隐藏',
  },
  'act.collapse': {
    en: 'Collapse',
    zh: '收起',
  },
  'act.done': {
    en: 'Done',
    zh: '完成',
  },
  'word.fingerprint': {
    en: 'Check code',
    zh: '校验码',
  },
  'word.protection': {
    en: 'Protection',
    zh: '保护方式',
  },
  'kind.unnamed': {
    en: 'Unnamed file',
    zh: '未命名文件',
  },
  'kind.text': {
    en: 'Text message',
    zh: '文本消息',
  },
  'kind.file': {
    en: 'File',
    zh: '文件',
  },
  'kind.newTransfer': {
    en: 'New transfer',
    zh: '新的传输',
  },

  // --- home ---------------------------------------------------------------------

  'home.eyebrow': {
    en: 'Offline transfer · air-gapped machine · one-time passphrase',
    zh: '离线传输 · 隔离网络 · 一次性口令',
  },
  'home.title': {
    en: 'Bring information into the air-gapped machine',
    zh: '把信息带进隔离的电脑',
  },
  'home.lead': {
    en: 'Text or a file is encoded into a run of QR codes that another device reads with its camera. Unencrypted by default, or protected with a passphrase; everything happens locally, touches no network and leaves nothing on disk.',
    zh: '把文本或文件编码成一串二维码，用另一台设备的摄像头读取。默认不加密，也可以用口令加密；全程在本地完成，不经过网络，也不在磁盘上留下任何痕迹。',
  },
  'home.stagingHint': {
    en: 'The staging area holds {count} received items, ready to be forwarded to the next device.',
    zh: '暂留区里有 {count} 项已接收的内容，可以继续转发给下一台设备。',
  },
  'home.openStaging': {
    en: 'Open the staging area',
    zh: '打开暂留区',
  },
  'home.send.title': {
    en: 'Send',
    zh: '发送',
  },
  'home.send.text': {
    en: 'Turn text or a file into QR codes that cycle until the other side has received it all. Unencrypted by default; a passphrase on request.',
    zh: '把文本或文件变成二维码，循环显示，直到对方接收完成。默认不加密，也可以用口令加密。',
  },
  'home.receive.title': {
    en: 'Receive',
    zh: '接收',
  },
  'home.receive.text': {
    en: 'Scan the codes with the camera, type the passphrase for encrypted transfers, and compare the check code with the sender.',
    zh: '用摄像头扫描二维码，加密的内容输入口令解密，再与发送端核对校验码。',
  },
  'home.choiceMore': {
    en: 'Start ',
    zh: '开始 ',
  },
  'home.steps.title': {
    en: 'A transfer in four steps',
    zh: '四步完成一次传输',
  },
  'home.steps.1.title': {
    en: 'Pick a direction',
    zh: '选方向',
  },
  'home.steps.1.text': {
    en: 'One device chooses Send, the other Receive.',
    zh: '一台设备选「发送」，另一台选「接收」。',
  },
  'home.steps.2.title': {
    en: 'Choose the protection',
    zh: '选保护方式',
  },
  'home.steps.2.text': {
    en: 'No encryption by default, so the receiver just scans; sensitive content can be sent under a passphrase.',
    zh: '默认不加密，接收端直接扫描；敏感内容可以选「口令加密」。',
  },
  'home.steps.3.title': {
    en: 'Scan',
    zh: '扫码',
  },
  'home.steps.3.text': {
    en: 'Hold it up to the camera; the frames are recognised in any order and rebuild themselves in sequence.',
    zh: '对准摄像头，多帧内容自动识别段序并循环。',
  },
  'home.steps.4.title': {
    en: 'Compare',
    zh: '核对',
  },
  'home.steps.4.text': {
    en: 'Against the check code on the sending screen, type its first and last 8 characters.',
    zh: '对照发送端的校验码，输入前后各 8 位。',
  },
  'home.assurances.title': {
    en: 'Security by design',
    zh: '安全设计',
  },
  'home.assure.1.title': {
    en: 'Optional passphrase encryption',
    zh: '可选的口令加密',
  },
  'home.assure.1.text': {
    en: 'No passphrase unless one is chosen. With one, the key is derived with Argon2id and every frame is authenticated with AES-256-GCM: photographed codes are unreadable without the passphrase.',
    zh: '不加密时无需口令。选「口令加密」则由 Argon2id 派生密钥，AES-256-GCM 逐帧认证加密，没有口令，拍下二维码也读不出内容。',
  },
  'home.assure.2.title': {
    en: 'Nothing is written down',
    zh: '不落盘',
  },
  'home.assure.2.text': {
    en: 'No cookies, local storage or cache. The content lives in memory only and is destroyed when the page is refreshed or closed.',
    zh: '没有 Cookie、本地存储或缓存。内容只存在于内存，刷新或关闭页面即销毁。',
  },
  'home.assure.3.title': {
    en: 'Compared by a person',
    zh: '人工核对',
  },
  'home.assure.3.text': {
    en: 'The receiver must compare the check code with the sending screen, and it covers the file name, the type and the length as well as the content. A file can be downloaded, or a text shown or copied, only once the two are confirmed identical.',
    zh: '接收端需要对照发送端核对校验码，它同时覆盖文件名、类型、长度和内容。确认一致后才能下载文件，或显示、复制文本。',
  },

  // --- options ------------------------------------------------------------------

  'opt.protection.none': {
    en: 'Unencrypted',
    zh: '不加密',
  },
  'opt.protection.passphrase': {
    en: 'Passphrase',
    zh: '口令加密',
  },
  'opt.size.label': {
    en: 'QR size',
    zh: '二维码尺寸',
  },
  'opt.size.xs': {
    en: 'Small · 57×57, for small screens',
    zh: '小 · 57×57，适合小屏幕',
  },
  'opt.size.s': {
    en: 'Medium · 77×77, recommended for an ordinary camera',
    zh: '中 · 77×77，普通摄像头推荐',
  },
  'opt.size.m': {
    en: 'Large · 97×97',
    zh: '大 · 97×97',
  },
  'opt.size.l': {
    en: 'Extra large · 121×121',
    zh: '特大 · 121×121',
  },
  'opt.size.xl': {
    en: 'Largest · 177×177, needs a sharp camera',
    zh: '最大 · 177×177，需要高清摄像头',
  },
  'opt.ecc.label': {
    en: 'Error correction',
    zh: '纠错级别',
  },
  'opt.ecc.L': {
    en: 'L · most capacity',
    zh: 'L · 容量最大',
  },
  'opt.ecc.M': {
    en: 'M · balanced',
    zh: 'M · 均衡',
  },
  'opt.ecc.Q': {
    en: 'Q · more error correction',
    zh: 'Q · 纠错较强',
  },
  'opt.ecc.H': {
    en: 'H · most error correction, recommended',
    zh: 'H · 纠错最强，推荐',
  },
  'opt.interval.label': {
    en: 'Frame interval',
    zh: '切换间隔',
  },
  'opt.interval.100': {
    en: 'Very fast · about 10 frames/s',
    zh: '很快 · 约 10 帧/秒',
  },
  'opt.interval.150': {
    en: 'Fast · about 6 frames/s',
    zh: '快 · 约 6 帧/秒',
  },
  'opt.interval.250': {
    en: 'Medium · about 3 frames/s',
    zh: '中速 · 约 3 帧/秒',
  },
  'opt.interval.400': {
    en: 'Slow',
    zh: '慢',
  },
  'opt.interval.700': {
    en: 'Very slow · recommended for an ordinary camera',
    zh: '很慢 · 普通摄像头推荐',
  },
  'opt.autowipe.5': {
    en: '5 minutes',
    zh: '5 分钟',
  },
  'opt.autowipe.15': {
    en: '15 minutes',
    zh: '15 分钟',
  },
  'opt.autowipe.30': {
    en: '30 minutes',
    zh: '30 分钟',
  },
  'opt.autowipe.60': {
    en: '60 minutes',
    zh: '60 分钟',
  },
  'opt.autowipe.0': {
    en: 'Never',
    zh: '不自动清空',
  },

  // --- send ---------------------------------------------------------------------

  'send.title': {
    en: 'Send',
    zh: '发送',
  },
  'send.title.relay': {
    en: 'Forward from the staging area',
    zh: '转发暂留区内容',
  },
  'send.placeholder': {
    en: 'Paste or type what to send, such as a wallet address or account details',
    zh: '粘贴或输入要发送的内容，例如钱包地址、账户信息',
  },
  'send.textArea.aria': {
    en: 'Text to send',
    zh: '要发送的文本',
  },
  'send.dropzone.aria': {
    en: 'Choose the file to send',
    zh: '选择要发送的文件',
  },
  'send.dropzone.title': {
    en: 'Click to choose a file, or drop one here',
    zh: '点击选择文件，或把文件拖拽到这里',
  },
  'send.dropzone.hint': {
    en: 'Up to {max}. A file is read into memory only and is uploaded nowhere.',
    zh: '最大 {max}。文件读取后只存在于内存，不会上传到任何地方。',
  },
  'seg.text': {
    en: 'Text',
    zh: '文本',
  },
  'seg.file': {
    en: 'File',
    zh: '文件',
  },
  'seg.aria': {
    en: 'Content type',
    zh: '内容类型',
  },
  'send.relayMeta': {
    en: 'From the staging area · {size} · the codes are regenerated with the protection chosen below',
    zh: '来自暂留区 · {size} · 将按下面的保护方式重新生成二维码',
  },
  'send.unencryptedWarning': {
    en: 'Unencrypted: no passphrase, the receiver just scans. Anyone who photographs the codes can read the content — and forge it. Use a passphrase for anything sensitive.',
    zh: '不加密：无需口令，接收端直接扫描。拍到二维码的人可以读出内容，也可以伪造内容。敏感内容请改用「口令加密」。',
  },
  'pass.hint.generate': {
    en: 'The receiver types the same passphrase: case does not matter, and spaces and symbols can be left out. A fresh one-time passphrase is generated each time.',
    zh: '接收端输入相同的口令即可：不区分大小写，空格和符号可以省略。默认每次生成新的一次性口令。',
  },
  'send.options': {
    en: 'QR settings',
    zh: '二维码设置',
  },
  'send.start': {
    en: 'Start the transfer',
    zh: '开始传输',
  },
  'send.summary.frames': {
    en: 'Frames',
    zh: '帧数',
  },
  'send.summary.chunkTerm': {
    en: 'Data per frame',
    zh: '每帧数据',
  },
  'send.summary.chunk': {
    en: '{n} bytes',
    zh: '{n} 字节',
  },
  'send.summary.qr': {
    en: 'QR code',
    zh: '二维码',
  },
  'send.summary.qrValue': {
    en: '{modules}×{modules} · ECC {ecc}',
    zh: '{modules}×{modules} · 纠错 {ecc}',
  },
  'send.summary.round': {
    en: 'Time per round',
    zh: '每轮用时',
  },
  'send.file.tooBig': {
    en: 'The file is too large ({size}); the limit is {max}.',
    zh: '文件过大（{size}），最多 {max}。',
  },
  'send.file.unreadable': {
    en: 'This file cannot be read; try another one.',
    zh: '无法读取这个文件，请换一个。',
  },
  'send.file.change': {
    en: 'Change file',
    zh: '更换文件',
  },
  'send.file.summaryMeta': {
    en: 'Read into memory · {size}',
    zh: '已读入内存 · {size}',
  },
  'send.issue.contentTooBig': {
    en: 'The content is too large; the limit is {max}.',
    zh: '内容过大，最多 {max}。',
  },
  'send.issue.textTooLong': {
    en: 'The text is too long; the limit is {max}.',
    zh: '文本过长，最多 {max}。',
  },
  'send.issue.frameTooSmall': {
    en: 'This QR size and error level together hold too little; choose a larger size or a lower error-correction level.',
    zh: '当前二维码尺寸与纠错级别的组合容量不足，请选择更大的尺寸或更低的纠错级别。',
  },
  'send.issue.tooManyFrames': {
    en: 'Too much content: at this size more than 65535 frames would be needed; choose a larger size.',
    zh: '内容太大：在当前尺寸下需要超过 65535 帧，请选择更大的尺寸。',
  },
  'send.weak.title': {
    en: 'The passphrase is weak',
    zh: '口令强度不足',
  },
  'send.weak.message': {
    en: 'This passphrase is estimated at about {bits} bits. Anyone who photographs the codes can try passphrases without limit; the weaker it is, the sooner it gives way, and the content with it. Generate a one-time passphrase instead. Send under this passphrase anyway?',
    zh: '这个口令估算只有约 {bits} 位强度。拍到二维码的人可以不受限制地反复尝试口令，口令越弱越快被猜中，内容也就会泄露。建议点「生成」换一个一次性口令。仍要用这个口令传输吗？',
  },
  'send.weak.confirm': {
    en: 'Send anyway',
    zh: '仍然传输',
  },
  'send.preparing.encrypted': {
    en: 'Encrypting and deriving the key…',
    zh: '正在加密并派生密钥…',
  },
  'send.preparing.plain': {
    en: 'Generating the QR codes…',
    zh: '正在生成二维码…',
  },
  'send.fail.reason': {
    en: 'The transfer cannot start: {reason}',
    zh: '无法开始传输：{reason}',
  },
  'send.fail.generic': {
    en: 'The transfer cannot start; try again.',
    zh: '无法开始传输，请重试。',
  },
  'send.fail.toast': {
    en: 'The transfer cannot start',
    zh: '无法开始传输',
  },

  // --- sending stage ------------------------------------------------------------

  'stage.aria.encrypted': {
    en: 'Encrypted QR codes; scan them with the receiver',
    zh: '加密二维码，请用接收端扫描',
  },
  'stage.aria.plain': {
    en: 'Unencrypted QR codes; scan them with the receiver',
    zh: '未加密的二维码，请用接收端扫描',
  },
  'stage.paused': {
    en: 'Paused',
    zh: '已暂停',
  },
  'stage.sending': {
    en: 'Sending',
    zh: '正在发送',
  },
  'stage.pass': {
    en: 'Passphrase',
    zh: '口令',
  },
  'stage.plainWarning': {
    en: 'Unencrypted: no passphrase, the receiver just scans. Anyone who photographs the codes can read the content — and forge it. Ask the receiver to compare the check code.',
    zh: '未加密：无需口令，接收端直接扫描。拍到二维码的人可以读出内容，也可以伪造内容，请对方核对校验码。',
  },
  'stage.check.file': {
    en: 'Check code · the receiver must compare it',
    zh: '校验码 · 接收端需核对',
  },
  'stage.check.encrypted': {
    en: 'Check code · the receiver must compare it',
    zh: '校验码 · 接收端需核对',
  },
  'stage.check.plain': {
    en: 'Check code · unencrypted, the receiver must compare it',
    zh: '校验码 · 未加密，请接收端核对',
  },
  'stage.fullHash': {
    en: 'Full SHA-256',
    zh: '完整 SHA-256',
  },
  'stage.hideHash': {
    en: 'Hide SHA-256',
    zh: '收起 SHA-256',
  },
  'stage.densityWarning': {
    en: 'The screen has too few pixels to show this QR size sharply; the receiver may fail to read it. Choose a smaller QR size below.',
    zh: '屏幕像素不足以清晰显示这个尺寸的二维码，接收端可能无法识别。请在下方改用较小的二维码尺寸。',
  },
  'stage.regenerating': {
    en: 'Remaking the QR codes… the receiver has to scan from the first frame again.',
    zh: '正在重新生成二维码…接收端需要从第一帧重新扫描。',
  },
  'stage.options.hint': {
    en: 'The interval takes effect at once. A smaller size or a stronger error correction is easier to read but carries less per frame, and remakes the codes, so the receiver starts over.',
    zh: '切换间隔立即生效。改小尺寸或提高纠错级别更容易识别，但每帧承载更少，并且会重新生成二维码，接收端需要重新扫描。',
  },
  'stage.pause': {
    en: 'Pause',
    zh: '暂停',
  },
  'stage.resume': {
    en: 'Resume',
    zh: '继续',
  },
  'stage.fullscreen': {
    en: 'Fullscreen',
    zh: '全屏',
  },
  'stage.exitFullscreen': {
    en: 'Exit fullscreen',
    zh: '退出全屏',
  },
  'stage.stop': {
    en: 'End the transfer',
    zh: '结束传输',
  },
  'stage.hint.single': {
    en: 'Scan this one code with the camera of the receiver.',
    zh: '请用接收端的摄像头扫描这个二维码。',
  },
  'stage.hint.cycle': {
    en: 'The codes cycle. When the receiver says it has received everything, click End the transfer.',
    zh: '二维码会循环显示。接收端提示「接收完成」后，点击「结束传输」。',
  },
  'stage.counter.single': {
    en: '1 frame in total',
    zh: '共 1 帧',
  },
  'stage.counter.multi': {
    en: 'Frame {index} / {count} · round {round}',
    zh: '第 {index} / {count} 帧 · 第 {round} 轮',
  },
  'stage.fail.toast': {
    en: 'The codes cannot be shown; end the transfer and try again.',
    zh: '二维码无法显示，请结束传输后重试。',
  },
  'stage.done.toast': {
    en: 'The transfer has ended. If the receiver has not finished, send it again.',
    zh: '传输已结束。如果接收端还没有完成，可以重新发送。',
  },

  // --- receive --------------------------------------------------------------------

  'receive.title': {
    en: 'Receive',
    zh: '接收',
  },
  'receive.passHint.camera': {
    en: 'Unencrypted codes need no passphrase; just scan. Encrypted codes need the passphrase shown on the sending screen: case does not matter, and spaces and symbols can be left out. Scanning may start first and the passphrase be typed once a transfer is seen; press Enter to confirm.',
    zh: '未加密的二维码无需口令，直接扫描即可。加密的二维码需要输入发送端的口令：不区分大小写，空格和符号可以省略。可以先开始扫描，识别到后再输入，按回车确认。',
  },
  'receive.passHint.noCamera': {
    en: 'This way of opening the page cannot use a camera; read codes from images instead. Unencrypted codes need no passphrase. Encrypted codes ignore case; type the passphrase and press Enter.',
    zh: '当前访问方式无法调用摄像头，可用「识别二维码图片」。未加密的二维码无需口令；加密的二维码不区分大小写，输入后按回车确认。',
  },
  'receive.scanHint': {
    en: 'Hold the codes inside the frame at the centre of the picture',
    zh: '将二维码对准画面中央的方框',
  },
  'receive.startScan': {
    en: 'Start scanning',
    zh: '开始扫描',
  },
  'receive.stopScan': {
    en: 'Stop scanning',
    zh: '停止扫描',
  },
  'receive.openingCamera': {
    en: 'Opening the camera…',
    zh: '正在打开摄像头…',
  },
  'receive.fromImages': {
    en: 'Read codes from images',
    zh: '识别二维码图片',
  },
  'receive.progress.deriving': {
    en: '{label} · deriving the key',
    zh: '{label} · 正在派生密钥',
  },
  'receive.progress.awaiting': {
    en: '{label} · waiting for the passphrase',
    zh: '{label} · 等待输入口令',
  },
  'receive.progress.rejected': {
    en: '{label} · wrong passphrase',
    zh: '{label} · 口令不正确',
  },
  'receive.progress.count': {
    en: '{got} / {total} frames',
    zh: '{got} / {total} 段',
  },
  'receive.progress.waiting': {
    en: '{got} frames in · waiting for the first frame',
    zh: '已收到 {got} 段 · 等待首帧',
  },
  'receive.done.encrypted.file': {
    en: 'Received. Compare the check code with the sending screen; once it matches, the file can be downloaded.',
    zh: '接收完成。请对照发送端核对校验码，通过后即可下载。',
  },
  'receive.done.encrypted.text': {
    en: 'Received. Compare the check code with the sending screen; once it matches, the text can be shown and copied.',
    zh: '接收完成。请对照发送端核对校验码，通过后才能显示和复制。',
  },
  'receive.done.encrypted.text.open': {
    en: 'Received. The text can be shown and copied at once; its check code can be compared with the sending screen all the same.',
    zh: '接收完成。文本可以直接显示和复制；也可以对照发送端核对校验码。',
  },
  'receive.done.plain.file': {
    en: 'Received, but this transfer was not encrypted: anyone who photographed the codes can read it. Compare the check code with the sending screen before downloading.',
    zh: '接收完成，但这次传输没有加密：拍到二维码的人都能读到它。请对照发送端核对校验码，通过后再下载。',
  },
  'receive.done.plain.text': {
    en: 'Received, but this transfer was not encrypted: anyone could have shown these codes. Compare the check code with the sending screen before the text is shown or copied.',
    zh: '接收完成，但这次传输没有加密：内容可能是任何人出示的。请对照发送端核对校验码，通过后才能显示或复制。',
  },
  'receive.done.plain.text.open': {
    en: 'Received, but this transfer was not encrypted: anyone could have shown these codes. The text can be shown and copied at once; comparing the check code with the sending screen first is advised.',
    zh: '接收完成，但这次传输没有加密：内容可能是任何人出示的。文本可以直接显示或复制；建议先对照发送端核对校验码。',
  },
  'receive.left.pending': {
    en: '{n} transfer(s) that had not arrived were given up: leaving this page forgets them.',
    zh: '已放弃 {n} 个未完成的接收：离开此页会丢弃它们。',
  },
  'receive.images.ignored': {
    en: 'At most 10 images are read at once; {n} more were not looked at.',
    zh: '一次最多识别 10 张图片，其余 {n} 张未处理。',
  },
  'receive.images.skipped.too-large': {
    en: '{n} image(s) were skipped as too large.',
    zh: '已跳过 {n} 张过大的图片。',
  },
  'receive.images.skipped.unsupported': {
    en: '{n} file(s) were skipped: not a PNG, JPEG, GIF, BMP or WebP image.',
    zh: '已跳过 {n} 个文件：不是 PNG、JPEG、GIF、BMP 或 WebP 图片。',
  },
  'receive.images.skipped.unreadable': {
    en: '{n} image(s) were skipped because they could not be opened.',
    zh: '已跳过 {n} 张无法打开的图片。',
  },
  'receive.stagingFull': {
    en: 'The staging area is full. Open it, clear some space, and receive again.',
    zh: '暂留区已满，请先打开暂留区清理，再重新接收。',
  },
  'notice.unsupportedVersion': {
    en: 'These codes come from a newer version of Heliograph; update the program on this machine.',
    zh: '扫到的二维码来自更新版本的隔空传码，请升级本机的程序。',
  },
  'notice.unsupportedKdf': {
    en: 'These codes come from a newer version of Heliograph, or use a protection this machine does not support; update the program.',
    zh: '扫到的二维码来自更新版本的隔空传码，或用了本机不支持的保护方式。请升级本机的程序。',
  },
  'notice.busy': {
    en: 'Too many transfers are being received at once; new codes are being ignored.',
    zh: '同时在接收的传输太多，已忽略新的二维码。',
  },
  'notice.derivationThrottled': {
    en: 'Too many different codes have been read; new attempts to open them are paused. Wait a moment and try again.',
    zh: '识别到过多不同的二维码，已暂停新的解密尝试，请稍候再试。',
  },
  'notice.malformedFrame': {
    en: 'A malformed unencrypted code was read and ignored. It does not disturb the transfer being received.',
    zh: '扫到一个不成形的未加密二维码，已忽略。它不影响正在接收的传输。',
  },
  'receive.error.derivationFailed': {
    en: 'Opening the transfer failed; scan it again.',
    zh: '解密准备失败，请重新扫描。',
  },
  'receive.error.malformed': {
    en: 'The data received is malformed; the transfer has been dropped.',
    zh: '收到的数据格式不正确，已丢弃这次传输。',
  },
  'receive.error.inconsistent': {
    en: 'A frame does not belong to its transfer; the transfer has been dropped.',
    zh: '二维码帧与所属的传输不一致，已丢弃这次传输。',
  },
  'receive.error.tooLarge': {
    en: 'The content is over the receiving limit (64 MB); it has been dropped.',
    zh: '内容超过接收上限（64 MB），已放弃。',
  },
  'receive.error.sizeMismatch': {
    en: 'The check failed: the length does not match the manifest. The transfer has been dropped; send it again.',
    zh: '校验失败：内容长度与清单不符，已丢弃。请重新传输。',
  },
  'receive.error.hashMismatch': {
    en: 'The check failed: the content does not match the manifest. The transfer has been dropped; send it again.',
    zh: '校验失败：内容与清单不一致，已丢弃。请重新传输。',
  },
  'receive.error.generic': {
    en: 'Receiving failed; the transfer has been dropped. Send it again.',
    zh: '接收失败，已丢弃这次传输。请重新传输。',
  },
  'receive.pass.confirmed': {
    en: 'Passphrase confirmed; waiting for codes.',
    zh: '口令已确认，等待识别二维码。',
  },
  'receive.pass.recovered': {
    en: 'The frames that did not open were not this transfer\'s; the passphrase is right and the transfer is being received.',
    zh: '之前打不开的帧并不属于这次传输：口令是正确的，正在继续接收。',
  },
  'receive.pass.required.new': {
    en: 'A new encrypted transfer has been seen; type its passphrase.',
    zh: '识别到新的加密传输，请输入它的口令。',
  },
  'receive.pass.required.first': {
    en: 'Encrypted codes have been seen; type the passphrase and press Enter.',
    zh: '已识别到加密二维码，请输入口令并按回车。',
  },
  'receive.pass.wrong': {
    en: 'Wrong passphrase. Type it again as the sending screen shows it, then press Enter.',
    zh: '口令不正确。请对照发送端重新输入，然后按回车。',
  },
  'receive.pass.wrong.legacy': {
    en: 'Wrong passphrase. This transfer comes from an older version: type it exactly as the sending screen shows it, then press Enter.',
    zh: '口令不正确。这次传输来自旧版本，请照发送端屏幕原样输入，然后按回车。',
  },
  'receive.pass.wrong.status': {
    en: 'The passphrase is wrong and nothing was opened. Type it again as the sending screen shows it; case does not matter, and spaces and symbols can be left out.',
    zh: '口令不正确，未能解密。请对照发送端重新输入；不区分大小写，空格和符号可以省略。',
  },
  'receive.pass.wrong.legacy.status': {
    en: 'The passphrase is wrong and nothing was opened. Transfers from the older version distinguish case and symbols: match the sending passphrase character for character.',
    zh: '口令不正确，未能解密。旧版本的传输区分大小写和符号，请与发送端的口令逐字一致。',
  },
  'receive.engine': {
    en: 'Decoder: {engine}',
    zh: '识别引擎：{engine}',
  },
  'receive.engine.native': {
    en: 'system',
    zh: '系统原生',
  },
  'receive.engine.bundled': {
    en: 'built-in',
    zh: '内置解码器',
  },
  'receive.noImages': {
    en: 'No codes were found in the images; try sharper ones.',
    zh: '图片里没有识别到二维码。请换一张更清晰的图片。',
  },
  'receive.noCamera': {
    en: 'This page cannot use a camera. Open it over localhost or HTTPS, or read codes from images instead.',
    zh: '当前页面无法调用摄像头。请通过 localhost 或 HTTPS 打开，或改用「识别二维码图片」。',
  },
  'receive.camera.disconnected': {
    en: 'The camera has disconnected. Start scanning again to continue.',
    zh: '摄像头已断开。如需继续，请重新开始扫描。',
  },
  'receive.camera.failed': {
    en: 'The camera cannot be opened.',
    zh: '无法打开摄像头。',
  },
  'receive.camera.released': {
    en: 'The camera has been switched off; it stays off until you start scanning again.',
    zh: '摄像头已自动关闭，需要再接收时再点「开始扫描」。',
  },
  'camera.unsupported': {
    en: 'This browser, opened this way, cannot use a camera.',
    zh: '当前浏览器或访问方式不支持调用摄像头。',
  },
  'camera.insecure': {
    en: 'The page must be opened over localhost or HTTPS for the browser to allow a camera.',
    zh: '页面需要通过 localhost 或 HTTPS 访问，浏览器才允许使用摄像头。',
  },
  'camera.not-found': {
    en: 'No camera was found.',
    zh: '未检测到摄像头设备。',
  },
  'camera.not-allowed': {
    en: 'Camera permission was denied; allow it in the site settings of the browser.',
    zh: '摄像头权限被拒绝，请在浏览器地址栏的权限设置中允许访问。',
  },
  'camera.not-readable': {
    en: 'The camera cannot be read; another program may be using it.',
    zh: '摄像头无法读取，可能被其他程序占用。',
  },
  'camera.over-constrained': {
    en: 'No camera matches what was asked for.',
    zh: '没有符合要求的摄像头。',
  },
  'camera.unknown': {
    en: 'The camera cannot be opened.',
    zh: '无法打开摄像头。',
  },

  // --- passphrase field -------------------------------------------------------------

  'pass.label': {
    en: 'Passphrase',
    zh: '口令',
  },
  'pass.placeholder.generate': {
    en: 'Click Generate for a one-time passphrase',
    zh: '点击「生成」创建一次性口令',
  },
  'pass.placeholder.type': {
    en: 'Type the passphrase shown on the sending screen',
    zh: '输入发送端屏幕上显示的口令',
  },
  'pass.eye.aria': {
    en: 'Show or hide the passphrase',
    zh: '显示或隐藏口令',
  },
  'pass.eye.title': {
    en: 'Show / hide',
    zh: '显示 / 隐藏',
  },
  'pass.generate': {
    en: 'Generate',
    zh: '生成',
  },
  'pass.generate.title': {
    en: 'Generate a fresh random one-time passphrase (about 79 bits of entropy)',
    zh: '生成新的随机一次性口令（约 79 位熵）',
  },
  'pass.strengthLine': {
    en: '{label} · about {bits} bits',
    zh: '{label} · 约 {bits} 位',
  },
  'pass.label.0': {
    en: 'Not set',
    zh: '未设置',
  },
  'pass.label.1': {
    en: 'Weak',
    zh: '弱',
  },
  'pass.label.2': {
    en: 'Fair',
    zh: '一般',
  },
  'pass.label.3': {
    en: 'Strong',
    zh: '强',
  },
  'pass.label.4': {
    en: 'Very strong',
    zh: '极强',
  },
  'pass.symbolsOnly': {
    en: 'A passphrase needs at least one letter or digit; spaces and symbols are ignored.',
    zh: '口令至少要有一个字母或数字：空格和符号都会被忽略',
  },
  'pass.empty': {
    en: 'Type a passphrase',
    zh: '请设置口令',
  },
  'pass.issue.short': {
    en: 'Too short: under {min} letters or digits, so it is easily guessed',
    zh: '口令偏短：不到 {min} 个字母或数字，容易被人猜到',
  },
  'pass.issue.common': {
    en: 'This passphrase is too common and easily guessed',
    zh: '这个口令太常见，很容易被猜到',
  },
  'pass.issue.weak': {
    en: 'Weak (about {bits} bits estimated); make it longer or click Generate',
    zh: '口令偏弱（估算约 {bits} 位），建议加长或点击「生成」',
  },

  // --- settings ---------------------------------------------------------------------

  'settings.title': {
    en: 'Settings',
    zh: '设置',
  },
  'settings.autowipe.title': {
    en: 'Wipe after inactivity',
    zh: '无操作时自动清空',
  },
  'settings.autowipe.desc': {
    en: 'When the time passes, the staging area, any transfer that has not arrived and the passphrase are destroyed. A transfer in progress is never interrupted.',
    zh: '到达时间后销毁暂留区、未完成的接收和口令；传输进行中不会触发。',
  },
  'settings.mask.title': {
    en: 'Hide sensitive content when the window loses focus',
    zh: '离开窗口时遮蔽敏感内容',
  },
  'settings.mask.desc': {
    en: 'Switching to another window or tab hides again any text and passphrase that were showing.',
    zh: '切到其他窗口或标签页时，自动重新隐藏已显示的文本和口令。',
  },
  'settings.sound.title': {
    en: 'Sounds',
    zh: '提示音',
  },
  'settings.sound.desc': {
    en: 'A short tone plays when something is received or a comparison fails.',
    zh: '接收完成或校验不一致时播放简短提示音。',
  },
  'settings.checkTexts.title': {
    en: 'Check code required for texts too',
    zh: '接收文本也要核对校验码',
  },
  'settings.checkTexts.desc': {
    en: 'On: a text, like a file, is shown and copied only once its check code is compared with the sending screen. Off: a text can be shown and copied as soon as it arrives, and the comparison is offered all the same. A file always waits for the check.',
    zh: '开启：文本和文件一样，对照发送端核对校验码之后才能显示和复制。关闭：文本收到即可显示和复制，仍可随时手动核对。文件始终需要核对。',
  },
  'settings.size.title': {
    en: 'Default QR size',
    zh: '默认二维码尺寸',
  },
  'settings.size.desc': {
    en: 'A larger size carries more per frame, but asks more of the screen and the camera.',
    zh: '尺寸越大每帧承载越多，但对屏幕和摄像头的要求越高。',
  },
  'settings.ecc.title': {
    en: 'Default error correction',
    zh: '默认纠错级别',
  },
  'settings.ecc.desc': {
    en: 'A higher level tolerates more damage and holds less data.',
    zh: '级别越高越耐污损，可容纳的数据越少。',
  },
  'settings.protection.desc': {
    en: 'Unencrypted: no passphrase, the receiver just scans, and anyone who photographs the codes can read the content or forge it. Passphrase: the receiver must type the passphrase of the sender.',
    zh: '不加密：无需口令，接收端直接扫描，但拍到二维码的人可以读出内容，也能伪造内容。口令加密：接收端必须输入发送端的口令。',
  },
  'settings.interval.title': {
    en: 'Default frame interval',
    zh: '默认切换间隔',
  },
  'settings.interval.desc': {
    en: 'How long the sending screen stays on each frame. Slow it down if the receiver struggles to read.',
    zh: '发送端每一帧停留的时间。接收端识别困难时调慢。',
  },
  'settings.note': {
    en: 'These settings last only for this visit. The page uses no cookies, local storage or cache of any kind; a refresh returns everything to the defaults.',
    zh: '设置只在本次打开期间有效。页面不使用 Cookie、本地存储或任何缓存，刷新后一切恢复默认。',
  },

  // --- verify form --------------------------------------------------------------------

  'verify.hint.required': {
    en: 'Find the check code on the sending screen and type its first {n} and last {n} characters. Nothing is shown or downloaded until they match.',
    zh: '在发送端屏幕上找到「校验码」，输入它的前 {n} 位和后 {n} 位。核对通过后才能显示或下载。',
  },
  'verify.hint.optional': {
    en: 'Find the check code on the sending screen and type its first {n} and last {n} characters, to be sure this is the transfer it shows.',
    zh: '在发送端屏幕上找到「校验码」，输入它的前 {n} 位和后 {n} 位，确认这就是它显示的那次传输。',
  },
  'verify.hint.legacy': {
    en: 'This transfer comes from an older version of Heliograph, whose screen shows only 4 characters at each end. Open its full SHA-256 and type the first {n} and last {n} characters.',
    zh: '这次传输来自旧版本的隔空传码，发送端只显示前后各 4 位。请打开发送端的「完整 SHA-256」，输入前 {n} 位和后 {n} 位。',
  },
  'verify.first': {
    en: 'First {n}',
    zh: '前 {n} 位',
  },
  'verify.last': {
    en: 'Last {n}',
    zh: '后 {n} 位',
  },
  'verify.ok': {
    en: 'They match: the transfer is the one whose check code the sending screen shows.',
    zh: '校验一致：与发送端显示的校验码相符。',
  },
  'verify.mismatch': {
    en: 'They do not match. Compare the check code on the sending screen and type it again; nothing can be shown or downloaded until they do.',
    zh: '校验不一致。请回到发送端核对校验码后重新输入；核对通过之前不会显示或提供下载。',
  },
  'verify.mismatch.optional': {
    en: 'They do not match: this is not the transfer whose check code the sending screen shows. Compare the code there and type it again.',
    zh: '校验不一致：这不是发送端屏幕上显示那个校验码的传输。请回到发送端核对后重新输入。',
  },

  // --- item card ------------------------------------------------------------------------

  'item.receivedAt': {
    en: 'received at {time}',
    zh: '{time} 收到',
  },
  'item.chip.unencrypted': {
    en: 'Unencrypted',
    zh: '未加密',
  },
  'item.chip.verified': {
    en: 'Verified',
    zh: '已核对',
  },
  'item.chip.pending': {
    en: 'To verify',
    zh: '待核对',
  },
  'item.download': {
    en: 'Download file',
    zh: '下载文件',
  },
  'item.forward': {
    en: 'Forward',
    zh: '转发',
  },
  'item.verify': {
    en: 'Compare check code',
    zh: '核对校验码',
  },
  'item.verify.hide': {
    en: 'Hide comparison',
    zh: '收起核对',
  },
  'item.text.locked': {
    en: 'The text stays hidden until the check code is compared with the sending screen.',
    zh: '核对校验码之前，文本保持隐藏。',
  },
  'item.text.unchecked': {
    en: 'Not checked yet. Compare the check code with the sending screen when you can.',
    zh: '尚未核对。方便时请对照发送端核对校验码。',
  },
  'item.delete': {
    en: 'Delete',
    zh: '删除',
  },
  'item.deleteConfirm': {
    en: 'Confirm delete',
    zh: '确认删除',
  },
  'item.toast.verified': {
    en: 'They match: the transfer is the one whose check code the sending screen shows.',
    zh: '校验一致：与发送端显示的校验码相符。',
  },
  'item.toast.copied': {
    en: 'Copied to the clipboard',
    zh: '已复制到剪贴板',
  },
  'item.toast.copyFailed': {
    en: 'Copying failed; show it and copy by hand',
    zh: '复制失败，请显示后手动选择复制',
  },
  'item.toast.notText': {
    en: 'The content is not valid text',
    zh: '内容不是有效的文本',
  },

  // --- text secret -----------------------------------------------------------------------

  'secret.copy': {
    en: 'Copy',
    zh: '复制',
  },
  'secret.area.aria': {
    en: 'Received text',
    zh: '接收到的文本',
  },
  'secret.chars': {
    en: '{n} characters',
    zh: '{n} 个字符',
  },
  'secret.invalid': {
    en: 'The content is not valid UTF-8 text; it cannot be shown.',
    zh: '内容不是有效的 UTF-8 文本，无法显示。',
  },

  // --- staging drawer ----------------------------------------------------------------------

  'staging.title': {
    en: 'Staging area',
    zh: '暂留区',
  },
  'staging.count': {
    en: '{n} items · {bytes}',
    zh: '{n} 项 · {bytes}',
  },
  'staging.clearAll': {
    en: 'Clear all',
    zh: '清空全部',
  },
  'staging.clearAllConfirm': {
    en: 'Confirm clear all',
    zh: '确认清空全部',
  },
  'staging.empty': {
    en: 'The staging area is empty',
    zh: '暂留区是空的',
  },
  'staging.emptyHint': {
    en: 'What is received appears here, ready to be forwarded to the next device.',
    zh: '接收到的内容会出现在这里，可以继续转发给下一台设备。',
  },
  'staging.foot': {
    en: 'Content is kept in memory only and is destroyed when the page is refreshed or closed. A forwarding transfer can choose its protection afresh.',
    zh: '内容只保存在内存中，刷新或关闭页面即销毁。转发时可以重新选择是否加密。',
  },

  // --- app shell dialogs and toasts ----------------------------------------------------------

  'app.clearStaging.title': {
    en: 'Clear the staging area',
    zh: '清空暂留区',
  },
  'app.clearStaging.message': {
    en: 'The {count} items in the staging area will be destroyed at once and cannot be recovered.',
    zh: '暂留区里的 {count} 项内容将立即销毁，无法恢复。',
  },
  'app.clearStaging.confirm': {
    en: 'Clear',
    zh: '清空',
  },
  'app.wipe.nothing': {
    en: 'There is nothing to wipe.',
    zh: '当前没有需要清空的内容。',
  },
  'app.wipe.title': {
    en: 'Wipe everything',
    zh: '清空全部内容',
  },
  'app.wipe.message': {
    en: 'The staging area, transfers that have not arrived, the passphrase and anything typed will be destroyed at once and cannot be recovered. Wipe everything?',
    zh: '暂留区、未完成的接收、口令和当前输入都会立即销毁，无法恢复。确定要清空吗？',
  },
  'app.wipe.confirm': {
    en: 'Wipe everything',
    zh: '全部清空',
  },
  'app.wipe.idle': {
    en: 'There has been no activity for a while, so everything has been wiped.',
    zh: '长时间没有操作，已自动清空全部内容。',
  },
  'app.wipe.done': {
    en: 'Everything has been wiped.',
    zh: '已清空全部内容。',
  },
  'app.idleWarn': {
    en: 'Everything will be wiped in 1 minute unless there is activity.',
    zh: '再有 1 分钟没有操作，将自动清空全部内容。',
  },

  // --- durations -----------------------------------------------------------------------------

  'dur.s': {
    en: '{n} s',
    zh: '{n} 秒',
  },
  'dur.ms': {
    en: '{m} min {s} s',
    zh: '{m} 分 {s} 秒',
  },
  'dur.m': {
    en: '{m} min',
    zh: '{m} 分钟',
  },
  'dur.h': {
    en: '{h} h {m} min',
    zh: '{h} 小时 {m} 分',
  },
});

/**
 * Picks a language from BCP 47 tags such as `zh-CN` or `en-GB`: the first
 * family that appears wins, and anything unrecognised falls to English.
 * @param {string[]} candidates language tags, most preferred first
 */
export function detectLanguage(candidates) {
  for (const tag of candidates ?? []) {
    const family = String(tag).toLowerCase().split('-')[0];
    if (family === 'zh') return 'zh';
    if (family === 'en') return 'en';
  }
  return 'en';
}

/** The tags this browser prefers, as far as it tells the page. */
function navigatorLanguages() {
  if (typeof navigator === 'undefined') return [];
  if (Array.isArray(navigator.languages) && navigator.languages.length > 0) return [...navigator.languages];
  return typeof navigator.language === 'string' ? [navigator.language] : [];
}

let lang = detectLanguage(navigatorLanguages());

/** 'en' or 'zh'. */
export function getLang() {
  return lang;
}

export function setLang(next) {
  lang = next === 'zh' ? 'zh' : 'en';
}

/**
 * The string for `key` in the current language, with `{name}` holes filled
 * from `params`. An unknown key comes back as itself, so a missing entry is
 * loud in the interface instead of silent in the code.
 * @param {string} key
 * @param {Record<string, string | number>} [params]
 */
export function t(key, params) {
  const entry = STRINGS[key];
  let text = entry ? entry[lang] ?? entry.en : undefined;
  if (typeof text !== 'string') return key;
  if (params) {
    for (const [name, value] of Object.entries(params)) {
      text = text.split(`{${name}}`).join(String(value));
    }
  }
  return text;
}
