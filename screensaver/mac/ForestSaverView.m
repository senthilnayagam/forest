// Forest screensaver for macOS.
//
// A ScreenSaverView hosting a WKWebView that runs the forest app from files
// bundled inside the .saver (Contents/Resources/web), served through a private
// "forest://" URL scheme. Nothing is loaded from the network. Serving through a
// scheme handler (rather than file://) gives the page a real origin, so its
// JavaScript modules and growth worker load the way they do in a browser.
#import <ScreenSaver/ScreenSaver.h>
#import <WebKit/WebKit.h>

static NSString *const kScheme = @"forest";

#pragma mark - Bundle file server

@interface ForestSchemeHandler : NSObject <WKURLSchemeHandler>
@property (nonatomic, strong) NSURL *root;
@end

@implementation ForestSchemeHandler

static NSString *MimeFor(NSString *ext) {
  static NSDictionary *types;
  static dispatch_once_t once;
  dispatch_once(&once, ^{
    types = @{
      @"html": @"text/html; charset=utf-8", @"js": @"text/javascript; charset=utf-8", @"mjs": @"text/javascript; charset=utf-8",
      @"css": @"text/css; charset=utf-8", @"json": @"application/json", @"png": @"image/png", @"jpg": @"image/jpeg",
      @"svg": @"image/svg+xml", @"wasm": @"application/wasm", @"glb": @"model/gltf-binary", @"txt": @"text/plain",
    };
  });
  return types[ext.lowercaseString] ?: @"application/octet-stream";
}

- (void)webView:(WKWebView *)webView startURLSchemeTask:(id<WKURLSchemeTask>)task {
  NSURL *url = task.request.URL;
  NSString *path = url.path.length > 1 ? [url.path substringFromIndex:1] : @"index.html";
  NSURL *file = [[self.root URLByAppendingPathComponent:path] URLByStandardizingPath];
  NSString *rootPath = [self.root URLByStandardizingPath].path;
  NSData *data = nil;
  if ([file.path hasPrefix:rootPath]) data = [NSData dataWithContentsOfURL:file]; // never serve outside the bundle
  if (!data) {
    NSHTTPURLResponse *r = [[NSHTTPURLResponse alloc] initWithURL:url statusCode:404 HTTPVersion:@"HTTP/1.1" headerFields:@{ @"Content-Type": @"text/plain" }];
    [task didReceiveResponse:r];
    [task didReceiveData:[@"not found" dataUsingEncoding:NSUTF8StringEncoding]];
    [task didFinish];
    return;
  }
  NSDictionary *headers = @{
    @"Content-Type": MimeFor(file.pathExtension),
    @"Content-Length": [NSString stringWithFormat:@"%lu", (unsigned long)data.length],
    @"Access-Control-Allow-Origin": @"*",
    @"Cache-Control": @"no-cache",
  };
  NSHTTPURLResponse *r = [[NSHTTPURLResponse alloc] initWithURL:url statusCode:200 HTTPVersion:@"HTTP/1.1" headerFields:headers];
  [task didReceiveResponse:r];
  [task didReceiveData:data];
  [task didFinish];
}

- (void)webView:(WKWebView *)webView stopURLSchemeTask:(id<WKURLSchemeTask>)task {}

@end

#pragma mark - Script message proxy (avoids a retain cycle with the content controller)

@interface ForestMessageProxy : NSObject <WKScriptMessageHandler>
@property (nonatomic, weak) id<WKScriptMessageHandler> target;
@end
@implementation ForestMessageProxy
- (void)userContentController:(WKUserContentController *)c didReceiveScriptMessage:(WKScriptMessage *)m {
  [self.target userContentController:c didReceiveScriptMessage:m];
}
@end

#pragma mark - Screensaver view

// Reports from inside the page: errors, console warnings, loading status.
// Shown on screen (bottom left) until the first scene is up, and always for
// errors; also written to the system log ("ForestSaver" in Console.app).
static NSString *const kBridgeJS =
  @"(function(){"
   "const post=(level,msg)=>{try{window.webkit.messageHandlers.forest.postMessage({level,msg:String(msg).slice(0,400)})}catch(e){}};"
   "window.__forestPost=post;"
   "addEventListener('error',e=>post('error',(e.message||'error')+' @ '+(e.filename||'').split('/').pop()+':'+(e.lineno||0)));"
   "addEventListener('unhandledrejection',e=>post('error','promise: '+((e.reason&&(e.reason.stack||e.reason.message))||e.reason)));"
   "for(const k of ['error','warn']){const o=console[k].bind(console);console[k]=(...a)=>{post(k,a.map(x=>x&&x.stack?x.stack:String(x)).join(' '));o(...a);};}"
   "const c=document.createElement('canvas');const gl=c.getContext('webgl2');post('status',gl?'WebGL2 ok':'WebGL2 NOT available');"
   "})();";

@interface ForestSaverView : ScreenSaverView <WKNavigationDelegate, WKScriptMessageHandler>
@property (nonatomic, strong) WKWebView *web;
@property (nonatomic, strong) ForestSchemeHandler *handler;
@property (nonatomic, strong) NSURL *startURL;
@property (nonatomic, strong) NSTextField *status;
@property (nonatomic, strong) NSMutableArray<NSString *> *lines;
@property (nonatomic) BOOL ready;
@end

@implementation ForestSaverView

- (instancetype)initWithFrame:(NSRect)frame isPreview:(BOOL)isPreview {
  self = [super initWithFrame:frame isPreview:isPreview];
  if (!self) return nil;
  self.animationTimeInterval = 1.0; // the page animates itself; this only paces animateOneFrame
  self.wantsLayer = YES;
  self.layer.backgroundColor = NSColor.blackColor.CGColor;
  self.lines = [NSMutableArray array];

  self.handler = [ForestSchemeHandler new];
  self.handler.root = [[NSBundle bundleForClass:[self class]].resourceURL URLByAppendingPathComponent:@"web" isDirectory:YES];

  // status line, bottom left
  self.status = [NSTextField wrappingLabelWithString:@"Forest: starting…"];
  self.status.font = [NSFont monospacedSystemFontOfSize:isPreview ? 7 : 12 weight:NSFontWeightRegular];
  self.status.textColor = [NSColor colorWithWhite:0.85 alpha:1];
  self.status.drawsBackground = YES;
  self.status.backgroundColor = [NSColor colorWithWhite:0 alpha:0.55];
  self.status.frame = NSMakeRect(12, 12, MAX(200, frame.size.width * 0.6), isPreview ? 40 : 120);
  self.status.autoresizingMask = NSViewMaxYMargin | NSViewMaxXMargin;
  [self addSubview:self.status];

  NSString *query = isPreview ? @"saver=1&preview=1" : @"saver=1";
  self.startURL = [NSURL URLWithString:[NSString stringWithFormat:@"%@://app/index.html?%@", kScheme, query]];
  [self openWebView];

  // Since macOS 14 the legacy screensaver host often keeps running after
  // dismissal. Honor its stop notification as well as stopAnimation.
  if (!isPreview) {
    [[NSDistributedNotificationCenter defaultCenter] addObserver:self selector:@selector(screensaverWillStop:)
                                                            name:@"com.apple.screensaver.willstop" object:nil];
  }
  return self;
}

- (void)openWebView {
  self.ready = NO;
  [self.lines removeAllObjects];
  WKWebViewConfiguration *cfg = [WKWebViewConfiguration new];
  [cfg setURLSchemeHandler:self.handler forURLScheme:kScheme];
  cfg.mediaTypesRequiringUserActionForPlayback = WKAudiovisualMediaTypeNone;
  ForestMessageProxy *proxy = [ForestMessageProxy new];
  proxy.target = self;
  [cfg.userContentController addScriptMessageHandler:proxy name:@"forest"];
  [cfg.userContentController addUserScript:[[WKUserScript alloc] initWithSource:kBridgeJS injectionTime:WKUserScriptInjectionTimeAtDocumentStart forMainFrameOnly:YES]];

  self.web = [[WKWebView alloc] initWithFrame:self.bounds configuration:cfg];
  self.web.autoresizingMask = NSViewWidthSizable | NSViewHeightSizable;
  self.web.navigationDelegate = self;
  [self.web setValue:@NO forKey:@"drawsBackground"]; // black, not white, while loading
  if (@available(macOS 13.3, *)) self.web.inspectable = YES; // Safari ▸ Develop ▸ <this Mac> ▸ Forest
  [self addSubview:self.web positioned:NSWindowBelow relativeTo:self.status];
  [self note:@"status" text:[NSString stringWithFormat:@"loading %@ from %@", self.startURL.absoluteString, self.handler.root.path]];
  [self.web loadRequest:[NSURLRequest requestWithURL:self.startURL]];
}

- (void)startAnimation {
  [super startAnimation];
  if (!self.web) [self openWebView];
}

- (void)stopAnimation {
  [super stopAnimation];
  // Releasing the page stops its render loop, workers, and playlist timers.
  WKWebView *web = self.web;
  self.web = nil;
  web.navigationDelegate = nil;
  [web.configuration.userContentController removeScriptMessageHandlerForName:@"forest"];
  [web stopLoading];
  [web removeFromSuperview];
  self.status.hidden = YES;
}

- (void)note:(NSString *)level text:(NSString *)text {
  NSLog(@"ForestSaver [%@] %@", level, text);
  BOOL err = [level isEqualToString:@"error"];
  if ([level isEqualToString:@"ready"]) { self.ready = YES; self.status.hidden = self.lines.count == 0 || ![self.lines.lastObject hasPrefix:@"✗"]; return; }
  [self.lines addObject:[NSString stringWithFormat:@"%@ %@", err ? @"✗" : [level isEqualToString:@"warn"] ? @"!" : @"·", text]];
  while (self.lines.count > 6) [self.lines removeObjectAtIndex:0];
  self.status.stringValue = [self.lines componentsJoinedByString:@"\n"];
  self.status.hidden = self.ready && !err;
}

- (void)userContentController:(WKUserContentController *)c didReceiveScriptMessage:(WKScriptMessage *)m {
  if (c != self.web.configuration.userContentController) return;
  NSDictionary *d = [m.body isKindOfClass:NSDictionary.class] ? m.body : @{};
  [self note:d[@"level"] ?: @"status" text:[d[@"msg"] description] ?: @""];
}

- (void)webView:(WKWebView *)w didFailProvisionalNavigation:(WKNavigation *)n withError:(NSError *)e { [self note:@"error" text:[@"page failed to load: " stringByAppendingString:e.localizedDescription]]; }
- (void)webView:(WKWebView *)w didFailNavigation:(WKNavigation *)n withError:(NSError *)e { [self note:@"error" text:[@"page failed: " stringByAppendingString:e.localizedDescription]]; }
- (void)webView:(WKWebView *)w didFinishNavigation:(WKNavigation *)n { [self note:@"status" text:@"page loaded, starting scene"]; }
- (void)webViewWebContentProcessDidTerminate:(WKWebView *)w {
  if (w != self.web) return;
  self.ready = NO;
  [self note:@"error" text:@"web content process ended (out of memory?) — reloading"];
  [w loadRequest:[NSURLRequest requestWithURL:self.startURL]];
}

- (void)screensaverWillStop:(NSNotification *)note {
  if (!self.isPreview) exit(0);
}

- (void)animateOneFrame {}

- (BOOL)hasConfigureSheet { return NO; }
- (NSWindow *)configureSheet { return nil; }

- (void)dealloc {
  [[NSDistributedNotificationCenter defaultCenter] removeObserver:self];
  [self.web.configuration.userContentController removeScriptMessageHandlerForName:@"forest"];
}

@end
