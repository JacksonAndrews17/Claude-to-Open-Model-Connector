// The review window on a Mac, run by the system's own osascript. It holds one WebKit view and nothing else:
// no address bar, no tabs, no extensions, no history. The page's address comes in on stdin, so that no other
// program can read it from the list of running commands.
ObjC.import('Cocoa');
ObjC.import('WebKit');

function run() {
  const input = $.NSFileHandle.fileHandleWithStandardInput.readDataToEndOfFile;
  const given = JSON.parse($.NSString.alloc.initWithDataEncoding(input, $.NSUTF8StringEncoding).js);
  if (!/^http:\/\/127\.0\.0\.1:\d+\//.test(given.url)) return;
  const origin = given.url.match(/^http:\/\/127\.0\.0\.1:\d+\//)[0];

  // Whoever was in front, so closing the window lands the person back in Claude or their terminal.
  const before = $.NSWorkspace.sharedWorkspace.frontmostApplication;
  const app = $.NSApplication.sharedApplication;
  app.setActivationPolicy($.NSApplicationActivationPolicyRegular);
  if (given.icon) app.setApplicationIconImage($.NSImage.alloc.initWithContentsOfFile(given.icon));

  // Copy, paste, undo and close need a menu to work from the keyboard.
  const bar = $.NSMenu.alloc.init;
  const menu = (title, items) => {
    const top = $.NSMenuItem.alloc.init, sub = $.NSMenu.alloc.initWithTitle(title);
    for (const [name, action, key] of items) sub.addItemWithTitleActionKeyEquivalent(name, action, key);
    top.setSubmenu(sub);
    bar.addItem(top);
  };
  menu('Halfdoor', [['Hide Halfdoor', 'hide:', 'h'], ['Close Halfdoor', 'performClose:', 'q']]);
  menu('Edit', [['Undo', 'undo:', 'z'], ['Redo', 'redo:', 'Z'], ['Cut', 'cut:', 'x'], ['Copy', 'copy:', 'c'], ['Paste', 'paste:', 'v'], ['Select All', 'selectAll:', 'a']]);
  menu('Window', [['Minimize', 'performMiniaturize:', 'm'], ['Close', 'performClose:', 'w']]);
  app.setMainMenu(bar);

  const style = $.NSWindowStyleMaskTitled | $.NSWindowStyleMaskClosable | $.NSWindowStyleMaskMiniaturizable | $.NSWindowStyleMaskResizable;
  const win = $.NSWindow.alloc.initWithContentRectStyleMaskBackingDefer($.NSMakeRect(0, 0, given.width, given.height), style, $.NSBackingStoreBuffered, false);
  win.setTitle('Halfdoor');
  win.setReleasedWhenClosed(false);
  win.setContentMinSize($.NSMakeSize(380, 480));

  const size = (w, h) => {
    const room = win.screen.js ? win.screen.visibleFrame : $.NSScreen.mainScreen.visibleFrame, now = win.frame;
    const width = Math.min(w, room.size.width), height = Math.min(h, room.size.height);
    const x = Math.max(room.origin.x, Math.min(now.origin.x + (now.size.width - width) / 2, room.origin.x + room.size.width - width));
    const y = Math.max(room.origin.y, Math.min(now.origin.y + now.size.height - height, room.origin.y + room.size.height - height));
    win.setFrameDisplayAnimate($.NSMakeRect(x, y, width, height), true, true);
  };

  ObjC.registerSubclass({
    name: 'HalfdoorWindow',
    protocols: ['NSWindowDelegate', 'WKScriptMessageHandler', 'WKNavigationDelegate'],
    methods: {
      'windowWillClose:': { types: ['void', ['id']], implementation: () => {
        if (before.js) before.activateWithOptions(0);
        app.terminate(null);
      } },
      // The page may only change the window's size, ask to be seen, or close it.
      'userContentController:didReceiveScriptMessage:': { types: ['void', ['id', 'id']], implementation: (_c, message) => {
        const [what, w, h] = String(ObjC.unwrap(message.body)).split(' ');
        if (what === 'size' && w >= 300 && w <= 2000 && h >= 300 && h <= 2000) size(Number(w), Number(h));
        else if (what === 'show') win.orderFrontRegardless;
        else if (what === 'front') { app.activateIgnoringOtherApps(true); win.makeKeyAndOrderFront(null); }
        else if (what === 'close') win.close;
      } },
      // The view never leaves Halfdoor's own page.
      'webView:decidePolicyForNavigationAction:decisionHandler:': { types: ['void', ['id', 'id', 'id']], implementation: (_v, action, decide) => {
        const to = String(action.request.URL.absoluteString.js);
        decide(to.startsWith(origin) ? 1 : 0);
      } },
    },
  });
  const helper = $.HalfdoorWindow.alloc.init;
  win.setDelegate(helper);

  const config = $.WKWebViewConfiguration.alloc.init;
  config.setWebsiteDataStore($.WKWebsiteDataStore.nonPersistentDataStore);
  config.userContentController.addScriptMessageHandlerName(helper, 'halfdoor');
  const view = $.WKWebView.alloc.initWithFrameConfiguration(win.contentView.bounds, config);
  view.setAutoresizingMask($.NSViewWidthSizable | $.NSViewHeightSizable);
  view.setNavigationDelegate(helper);
  win.contentView.addSubview(view);
  view.loadRequest($.NSURLRequest.requestWithURL($.NSURL.URLWithString(given.url)));

  win.center;
  win.makeKeyAndOrderFront(null);
  win.makeFirstResponder(view);
  app.activateIgnoringOtherApps(true);
  app.run;
}
