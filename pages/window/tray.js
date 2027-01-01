// The small icon at the top of a Mac's screen: how many answers wait, and a menu to open Halfdoor. It knows only a
// number. Halfdoor writes one line for each change on stdin ("3"), and reads what was chosen from stdout ("open").
// It ends by itself when Halfdoor does, because stdin then closes.
ObjC.import('stdlib');
ObjC.import('Cocoa');

function run() {
  const app = $.NSApplication.sharedApplication;
  app.setActivationPolicy($.NSApplicationActivationPolicyAccessory);
  const input = $.NSFileHandle.fileHandleWithStandardInput, output = $.NSFileHandle.fileHandleWithStandardOutput;
  const say = (word) => output.writeData($(word + '\n').dataUsingEncoding($.NSUTF8StringEncoding));
  const item = $.NSStatusBar.systemStatusBar.statusItemWithLength(-1); // as wide as it needs
  const first = $.NSMenuItem.alloc.initWithTitleActionKeyEquivalent('', 'review:', '');

  // The half door from the logo, drawn in one color so that it suits a light and a dark menu bar.
  const mark = $.NSImage.alloc.initWithSize($.NSMakeSize(18, 18));
  mark.lockFocus;
  $.NSColor.blackColor.set;
  const frame = $.NSBezierPath.bezierPathWithRoundedRectXRadiusYRadius($.NSMakeRect(3.5, 1.5, 11, 15), 2, 2);
  frame.setLineWidth(1.5);
  frame.stroke;
  $.NSBezierPath.fillRect($.NSMakeRect(4, 2, 10, 7));
  mark.unlockFocus;
  mark.setTemplate(true);

  const show = (n) => {
    const words = n === 1 ? '1 answer waits for you' : n + ' answers wait for you';
    item.button.setImage(mark);
    item.button.setImagePosition($.NSImageLeft);
    item.button.setTitle(n > 99 ? ' 99+' : ' ' + n);
    item.button.setToolTip('Halfdoor: ' + words);
    item.button.setAccessibilityLabel('Halfdoor: ' + words);
    first.setTitle('Review: ' + words);
    item.setVisible(n > 0);
  };

  let rest = '';
  ObjC.registerSubclass({
    name: 'HalfdoorTray',
    methods: {
      'review:': { types: ['void', ['id']], implementation: () => say('review') },
      'home:': { types: ['void', ['id']], implementation: () => say('home') },
      'read:': { types: ['void', ['id']], implementation: () => {
        const data = input.availableData;
        if (Number(data.length) === 0) { app.terminate(null); return; }
        rest += $.NSString.alloc.initWithDataEncoding(data, $.NSUTF8StringEncoding).js;
        const lines = rest.split('\n');
        rest = lines.pop();
        const last = lines.pop();
        if (last !== undefined && /^\d{1,6}$/.test(last)) { show(Number(last)); say('shown ' + last); }
        input.waitForDataInBackgroundAndNotify;
      } },
    },
  });
  const helper = $.HalfdoorTray.alloc.init;
  const menu = $.NSMenu.alloc.init;
  first.setTarget(helper);
  menu.addItem(first);
  const open = $.NSMenuItem.alloc.initWithTitleActionKeyEquivalent('Open Halfdoor', 'home:', '');
  open.setTarget(helper);
  menu.addItem(open);
  item.setMenu(menu);
  item.setVisible(false);
  $.NSNotificationCenter.defaultCenter.addObserverSelectorNameObject(helper, 'read:', $.NSFileHandleDataAvailableNotification, input);
  input.waitForDataInBackgroundAndNotify;
  app.run;
}
