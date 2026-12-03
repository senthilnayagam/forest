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

#pragma mark - Screensaver view

@interface ForestSaverView : ScreenSaverView
@property (nonatomic, strong) WKWebView *web;
@property (nonatomic, strong) ForestSchemeHandler *handler;
@property (nonatomic, strong) NSURL *startURL;
@property (nonatomic) BOOL blanked;
@end

@implementation ForestSaverView

- (instancetype)initWithFrame:(NSRect)frame isPreview:(BOOL)isPreview {
  self = [super initWithFrame:frame isPreview:isPreview];
  if (!self) return nil;
  self.animationTimeInterval = 1.0; // the page animates itself; this only paces animateOneFrame
  self.wantsLayer = YES;
  self.layer.backgroundColor = NSColor.blackColor.CGColor;

  self.handler = [ForestSchemeHandler new];
  self.handler.root = [[NSBundle bundleForClass:[self class]].resourceURL URLByAppendingPathComponent:@"web" isDirectory:YES];

  WKWebViewConfiguration *cfg = [WKWebViewConfiguration new];
  [cfg setURLSchemeHandler:self.handler forURLScheme:kScheme];
  cfg.mediaTypesRequiringUserActionForPlayback = WKAudiovisualMediaTypeNone;
  cfg.suppressesIncrementalRendering = YES;

  self.web = [[WKWebView alloc] initWithFrame:self.bounds configuration:cfg];
  self.web.autoresizingMask = NSViewWidthSizable | NSViewHeightSizable;
  [self.web setValue:@NO forKey:@"drawsBackground"]; // black, not white, while loading
  [self addSubview:self.web];

  NSString *query = isPreview ? @"saver=1&preview=1" : @"saver=1";
  self.startURL = [NSURL URLWithString:[NSString stringWithFormat:@"%@://app/index.html?%@", kScheme, query]];
  [self.web loadRequest:[NSURLRequest requestWithURL:self.startURL]];

  // Since macOS 14 the legacy screensaver host often keeps running (and
  // rendering) after the screensaver is dismissed. Quit when the system says
  // the screensaver is stopping, so the GPU isn't left busy in the background.
  if (!isPreview) {
    [[NSDistributedNotificationCenter defaultCenter] addObserver:self selector:@selector(screensaverWillStop:)
                                                            name:@"com.apple.screensaver.willstop" object:nil];
  }
  return self;
}

- (void)screensaverWillStop:(NSNotification *)note {
  if (!self.isPreview) exit(0);
}

- (void)startAnimation {
  [super startAnimation];
  // reload if a previous stop blanked the page (host reused for another run)
  if (self.blanked) { self.blanked = NO; [self.web loadRequest:[NSURLRequest requestWithURL:self.startURL]]; }
}

- (void)stopAnimation {
  [super stopAnimation];
  if (!self.isPreview) { [self.web loadHTMLString:@"" baseURL:nil]; self.blanked = YES; } // free the GPU as soon as we're told to stop
}

- (void)animateOneFrame {}

- (BOOL)hasConfigureSheet { return NO; }
- (NSWindow *)configureSheet { return nil; }

- (void)dealloc {
  [[NSDistributedNotificationCenter defaultCenter] removeObserver:self];
}

@end
