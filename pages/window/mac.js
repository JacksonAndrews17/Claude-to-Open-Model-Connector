// The review window on a Mac, run by the system's own osascript. It holds one WebKit view and nothing else:
// no address bar, no tabs, no extensions, no history. The page's address comes in on stdin, so that no other
// program can read it from the list of running commands. Any error thrown here ends osascript with a failure,
// and Halfdoor then opens the normal browser instead.
ObjC.import('stdlib');
ObjC.import('Cocoa');
ObjC.import('WebKit');

function run() {
  const input = $.NSFileHandle.fileHandleWithStandardInput.readDataToEndOfFile;
  const given = JSON.parse($.NSString.alloc.initWithDataEncoding(input, $.NSUTF8StringEncoding).js);
  const match = /^http:\/\/127\.0\.0\.1:\d+\//.exec(given.url);
  if (!match) throw new Error('not a Halfdoor address');
  const origin = match[0];

  // Without this the menu bar and Dock say "osascript".
  try {
    $.NSBundle.mainBundle.infoDictionary.setValueForKey($('Halfdoor'), $('CFBundleName'));
    $.NSProcessInfo.processInfo.setProcessName($('Halfdoor'));
  } catch (e) { /* only the name is wrong then */ }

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
  menu('Halfdoor', [['Hide Halfdoor', 'hide:', 'h'], ['Quit Halfdoor', 'performClose:', 'q']]);
  menu('Edit', [['Undo', 'undo:', 'z'], ['Redo', 'redo:', 'Z'], ['Cut', 'cut:', 'x'], ['Copy', 'copy:', 'c'], ['Paste', 'paste:', 'v'], ['Select All', 'selectAll:', 'a']]);
  menu('Window', [['Minimize', 'performMiniaturize:', 'm'], ['Close', 'performClose:', 'w']]);
  app.setMainMenu(bar);

  const style = $.NSWindowStyleMaskTitled | $.NSWindowStyleMaskClosable | $.NSWindowStyleMaskMiniaturizable | $.NSWindowStyleMaskResizable;
  const win = $.NSWindow.alloc.initWithContentRectStyleMaskBackingDefer($.NSMakeRect(0, 0, given.width, given.height), style, $.NSBackingStoreBuffered, false);
  win.setTitle('Halfdoor');
  win.setReleasedWhenClosed(false);
  win.setContentMinSize($.NSMakeSize(380, 480));

  // Keeps the top edge and middle where they are, and stays on the screen.
  const size = (w, h) => {
    const screen = win.screen.isNil() ? $.NSScreen.mainScreen : win.screen;
    const room = screen.visibleFrame, now = win.frame;
    const width = Math.min(w, room.size.width), height = Math.min(h, room.size.height);
    const x = Math.max(room.origin.x, Math.min(now.origin.x + (now.size.width - width) / 2, room.origin.x + room.size.width - width));
    const y = Math.max(room.origin.y, Math.min(now.origin.y + now.size.height - height, room.origin.y + room.size.height - height));
    win.setFrameDisplayAnimate($.NSMakeRect(x, y, width, height), true, true);
  };

  // A link to a website opens in the person's browser, never in here.
  const outside = (url) => {
    if (String(url.scheme.js) === 'https') $.NSWorkspace.sharedWorkspace.openURL(url);
  };

  const print = (view) => {
    const job = view.printOperationWithPrintInfo($.NSPrintInfo.sharedPrintInfo);
    job.view.setFrame(view.bounds); // It starts with no size, which prints empty pages.
    job.runOperationModalForWindowDelegateDidRunSelectorContextInfo(win, $(), null, null);
  };

  let view, loaded = false, typed = false;
  // None of these methods takes a block to call back: JavaScript for Automation can't reliably call one.
  ObjC.registerSubclass({
    name: 'HalfdoorWindow',
    methods: {
      // The red button, Command-W and Command-Q. The page says when someone has typed something it hasn't sent.
      'windowShouldClose:': { types: ['bool', ['id']], implementation: () => {
        if (!typed) return true;
        const ask = $.NSAlert.alloc.init;
        ask.setMessageText('Close and lose what you typed?');
        ask.setInformativeText('Your changes to this text have not been sent or saved. Nothing else changes.');
        ask.addButtonWithTitle('Keep editing');
        ask.addButtonWithTitle('Close');
        return Number(ask.runModal) === 1001; // The second button.
      } },
      // Quit from the Dock, and logging out. Without this the window ignored both.
      'quit:with:': { types: ['void', ['id', 'id']], implementation: () => { win.performClose(null); } },
      'windowWillClose:': { types: ['void', ['id']], implementation: () => {
        if (!before.isNil()) before.activateWithOptions(0);
        app.terminate(null); // Ends with success.
      } },
      // The page may only change the window's size, colors and place above others, ask to be seen, say that text is unsent, print, or close it.
      'userContentController:didReceiveScriptMessage:': { types: ['void', ['id', 'id']], implementation: (_c, message) => {
        const [what, w, h] = String(ObjC.unwrap(message.body)).split(' ');
        if (what === 'size' && w >= 300 && w <= 2000 && h >= 300 && h <= 2000) size(Number(w), Number(h));
        else if (what === 'show') win.orderFrontRegardless;
        else if (what === 'front') { win.orderFrontRegardless; app.activateIgnoringOtherApps(true); win.makeKeyAndOrderFront(null); }
        else if (what === 'pin') win.setLevel(w === '1' ? $.NSFloatingWindowLevel : $.NSNormalWindowLevel);
        else if (what === 'look') win.setAppearance(w === 'dark' || w === 'light' ? $.NSAppearance.appearanceNamed(w === 'dark' ? 'NSAppearanceNameDarkAqua' : 'NSAppearanceNameAqua') : $());
        else if (what === 'text') typed = w === '1';
        else if (what === 'print') { try { print(view); } catch (e) { /* nothing is printed */ } }
        else if (what === 'close') win.close;
      } },
      // The view never leaves Halfdoor's own page.
      'webView:didStartProvisionalNavigation:': { types: ['void', ['id', 'id']], implementation: (web) => {
        const url = web.URL;
        if (url.isNil() || String(url.absoluteString.js).startsWith(origin)) return;
        web.stopLoading;
        outside(url);
      } },
      'webView:didFinishNavigation:': { types: ['void', ['id', 'id']], implementation: () => { loaded = true; } },
      // The page itself never came, so the browser should be tried.
      'webView:didFailProvisionalNavigation:withError:': { types: ['void', ['id', 'id', 'id']], implementation: () => {
        if (!loaded) $.exit(1);
      } },
      // Links that ask for a new window.
      'webView:createWebViewWithConfiguration:forNavigationAction:windowFeatures:': { types: ['id', ['id', 'id', 'id', 'id']], implementation: (_v, _c, action) => {
        outside(action.request.URL);
        return $();
      } },
    },
  });
  const helper = $.HalfdoorWindow.alloc.init;
  win.setDelegate(helper);
  $.NSAppleEventManager.sharedAppleEventManager.setEventHandlerAndSelectorForEventClassAndEventID(helper, 'quit:with:', 0x61657674, 0x71756974); // 'aevt', 'quit'

  const config = $.WKWebViewConfiguration.alloc.init;
  config.setWebsiteDataStore($.WKWebsiteDataStore.nonPersistentDataStore);
  // 2 is "none": without it macOS stops the page seconds after the window is hidden or the screen is locked. Halfdoor
  // then takes the window for closed and opens another.
  try { config.preferences.inactiveSchedulingPolicy = 2; } catch (e) { /* before macOS 14 */ }
  config.userContentController.addScriptMessageHandlerName(helper, 'halfdoor');
  // A WebKit view ignores window.print(), so the page's call is passed on to the window. 0: before the page's scripts.
  config.userContentController.addUserScript($.WKUserScript.alloc.initWithSourceInjectionTimeForMainFrameOnly(
    "window.print = () => window.webkit.messageHandlers.halfdoor.postMessage('print');", 0, true));
  view = $.WKWebView.alloc.initWithFrameConfiguration(win.contentView.bounds, config);
  view.setAutoresizingMask($.NSViewWidthSizable | $.NSViewHeightSizable);
  view.setNavigationDelegate(helper);
  view.setUIDelegate(helper);
  win.contentView.addSubview(view);
  view.loadRequest($.NSURLRequest.requestWithURL($.NSURL.URLWithString(given.url)));

  win.center;
  win.makeFirstResponder(view);
  // It opened by itself, so the person may be typing somewhere else: it is seen, but the keys stay where they were.
  if (given.quiet) win.orderFrontRegardless;
  else { win.makeKeyAndOrderFront(null); app.activateIgnoringOtherApps(true); }
  // In its own app macOS holds back every request, such as Quit from the Dock, until this function ends. The app then
  // stays open by itself (OSAAppletStayOpen), and needs these kept. Under osascript the loop has to run here.
  if (String($.NSBundle.mainBundle.bundlePath.js).endsWith('.app')) globalThis.kept = [win, view, helper, config, before, bar];
  else app.run;
}
