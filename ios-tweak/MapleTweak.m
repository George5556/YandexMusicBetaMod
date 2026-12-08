// MapleTweak — нативный твик для Яндекс Музыки iOS (v714, iOS 16+).
// Фон + крупная строка текста с караоке-подсветкой. Без меню: всё константами.
//
// Собирается как dylib и вшивается в Payload/Maple.app/Frameworks/MapleTweak.dylib.

#import <UIKit/UIKit.h>
#import <Foundation/Foundation.h>
#import <MediaPlayer/MediaPlayer.h>
#import <QuartzCore/QuartzCore.h>

#define MAPLE_DEBUG 1

static NSString *const kSkipKey = @"MapleModSkip";

static UIImageView *gBackground;
static UIImage *gBackgroundImage;
static UIImageView *gVeil;
static UIView *gShade;
static UIView *gLyricBox;
static UILabel *gLyricBase;
static UILabel *gLyricFill;
static UILabel *gNextLine;
static UIView *gFillMask;
static UILabel *gDebug;

static UIColor *gAccentColor;
static UIView *gAurora;
static NSMutableArray<CAGradientLayer *> *gAuroraBlobs;
static CAEmitterLayer *gEmitter;

static NSString *gTrackTitle;
static NSString *gTrackArtist;
static NSString *gTrackKey;
static NSArray<NSDictionary *> *gLines;
static NSString *gLyricSource;

static NSTimeInterval gBasePosition;
static CFTimeInterval gBaseTime;
static double gRate;
static NSTimeInterval gLastElapsed;

static NSMutableDictionary<NSString *, NSString *> *gOfficialLrcByTitle;
static NSMutableDictionary<NSString *, NSString *> *gPendingLrcUrls;
static NSMutableSet<NSString *> *gLrclibTried;

#pragma mark - LRC

static NSArray<NSDictionary *> *MapleParseLrc(NSString *raw) {
    if (raw.length == 0) return @[];

    NSMutableArray *out = [NSMutableArray array];
    NSRegularExpression *re = [NSRegularExpression regularExpressionWithPattern:@"\\[(\\d{1,3}):(\\d{1,2})(?:[.:](\\d{1,3}))?\\]"
                                                                         options:0 error:nil];

    for (NSString *rawLine in [raw componentsSeparatedByString:@"\n"]) {
        NSString *line = [rawLine stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceAndNewlineCharacterSet]];
        if (line.length == 0) continue;

        NSArray<NSTextCheckingResult *> *matches = [re matchesInString:line options:0 range:NSMakeRange(0, line.length)];
        if (matches.count == 0) continue;

        NSString *text = [[re stringByReplacingMatchesInString:line options:0 range:NSMakeRange(0, line.length) withTemplate:@""]
            stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceAndNewlineCharacterSet]];
        if (text.length == 0) continue;

        for (NSTextCheckingResult *m in matches) {
            NSInteger minutes = [[line substringWithRange:[m rangeAtIndex:1]] integerValue];
            NSInteger seconds = [[line substringWithRange:[m rangeAtIndex:2]] integerValue];
            NSString *frac = [m rangeAtIndex:3].location == NSNotFound ? @"" : [line substringWithRange:[m rangeAtIndex:3]];
            NSString *frac3 = [frac stringByPaddingToLength:3 withString:@"0" startingAtIndex:0];
            NSInteger ms = [[frac3 substringToIndex:3] integerValue];
            double t = (minutes * 60 + seconds) * 1000.0 + ms;

            [out addObject:@{ @"t": @(t), @"s": text }];
        }
    }

    [out sortUsingComparator:^NSComparisonResult(NSDictionary *a, NSDictionary *b) {
        return [a[@"t"] compare:b[@"t"]];
    }];

    return out;
}

static NSString *MapleLrcTitle(NSString *raw) {
    for (NSString *line in [raw componentsSeparatedByString:@"\n"]) {
        NSString *t = [line stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceAndNewlineCharacterSet]];
        if ([t.lowercaseString hasPrefix:@"[ti:"]) {
            NSRange end = [t rangeOfString:@"]"];
            if (end.location != NSNotFound) {
                return [[t substringWithRange:NSMakeRange(4, end.location - 4)] stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceCharacterSet]];
            }
        }
    }
    return nil;
}

static NSString *MapleNormalize(NSString *value) {
    if (value.length == 0) return @"";
    NSString *lower = value.lowercaseString;
    NSCharacterSet *drop = [NSCharacterSet characterSetWithCharactersInString:@"()[]{}.,!?\"'’“”–—-"];
    return [[lower componentsSeparatedByCharactersInSet:drop] componentsJoinedByString:@" "];
}

#pragma mark - Official lyrics capture

@interface MapleLyricsProtocol : NSURLProtocol
@property (nonatomic, strong) NSURLSessionDataTask *task;
+ (void)handleResponseForURL:(NSURL *)url data:(NSData *)data;
+ (void)collectDownloadUrls:(id)node into:(NSMutableArray *)out depth:(NSInteger)depth;
+ (void)fetchLrc:(NSURL *)url;
+ (void)storeLrc:(NSString *)raw forURL:(NSURL *)url;
@end

@implementation MapleLyricsProtocol

+ (BOOL)canInitWithRequest:(NSURLRequest *)request {
    if ([NSURLProtocol propertyForKey:kSkipKey inRequest:request]) return NO;

    NSString *url = request.URL.absoluteString.lowercaseString;
    if (![url containsString:@"lyric"]) return NO;

    NSString *host = request.URL.host.lowercaseString;
    return [host hasSuffix:@"yandex.net"] || [host hasSuffix:@"yandex.ru"] || [host hasSuffix:@"yandex.com"];
}

+ (NSURLRequest *)canonicalRequestForRequest:(NSURLRequest *)request {
    return request;
}

- (void)startLoading {
    NSMutableURLRequest *request = [self.request mutableCopy];
    [NSURLProtocol setProperty:@YES forKey:kSkipKey inRequest:request];

    NSURLSession *session = [NSURLSession sessionWithConfiguration:[NSURLSessionConfiguration ephemeralSessionConfiguration]];
    __weak typeof(self) weakSelf = self;

    self.task = [session dataTaskWithRequest:request completionHandler:^(NSData *data, NSURLResponse *response, NSError *error) {
        __strong typeof(weakSelf) self = weakSelf;
        if (!self) return;

        if (error) {
            [self.client URLProtocol:self didFailWithError:error];
            return;
        }

        [self.client URLProtocol:self didReceiveResponse:response cacheStoragePolicy:NSURLCacheStorageNotAllowed];
        if (data.length) [self.client URLProtocol:self didLoadData:data];
        [self.client URLProtocolDidFinishLoading:self];

        [MapleLyricsProtocol handleResponseForURL:request.URL data:data];
    }];

    [self.task resume];
}

- (void)stopLoading {
    [self.task cancel];
    self.task = nil;
}

+ (void)handleResponseForURL:(NSURL *)url data:(NSData *)data {
    if (data.length == 0) return;

    NSString *text = [[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding];
    if (text.length == 0) return;

    // JSON с ссылкой на LRC: забираем файл сами.
    if ([text hasPrefix:@"{"] || [text hasPrefix:@"["]) {
        id json = [NSJSONSerialization JSONObjectWithData:data options:0 error:nil];
        NSMutableArray *urls = [NSMutableArray array];
        [MapleLyricsProtocol collectDownloadUrls:json into:urls depth:0];

        for (NSString *candidate in urls) {
            NSURL *lrcUrl = [NSURL URLWithString:candidate];
            if (!lrcUrl) continue;
            [gPendingLrcUrls setObject:candidate forKey:candidate];
            [MapleLyricsProtocol fetchLrc:lrcUrl];
        }
        return;
    }

    if ([text containsString:@"["] && [text containsString:@"]"]) {
        [MapleLyricsProtocol storeLrc:text forURL:url];
    }
}

+ (void)collectDownloadUrls:(id)node into:(NSMutableArray *)out depth:(NSInteger)depth {
    if (depth > 8 || node == nil) return;

    if ([node isKindOfClass:[NSString class]]) {
        NSString *s = node;
        if ([s containsString:@"://"] && ([s containsString:@".lrc"] || [s.lowercaseString containsString:@"lyric"])) {
            [out addObject:s];
        }
        return;
    }

    if ([node isKindOfClass:[NSArray class]]) {
        for (id item in node) [self collectDownloadUrls:item into:out depth:depth + 1];
        return;
    }

    if ([node isKindOfClass:[NSDictionary class]]) {
        for (id key in node) [self collectDownloadUrls:node[key] into:out depth:depth + 1];
    }
}

+ (void)fetchLrc:(NSURL *)url {
    NSMutableURLRequest *request = [NSMutableURLRequest requestWithURL:url];
    [NSURLProtocol setProperty:@YES forKey:kSkipKey inRequest:request];

    NSURLSessionDataTask *task = [[NSURLSession sharedSession] dataTaskWithRequest:request
                                                                completionHandler:^(NSData *data, NSURLResponse *response, NSError *error) {
        if (error || data.length == 0) return;
        NSString *text = [[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding];
        if (text.length == 0) return;
        [MapleLyricsProtocol storeLrc:text forURL:url];
    }];
    [task resume];
}

+ (void)storeLrc:(NSString *)raw forURL:(NSURL *)url {
    NSArray *parsed = MapleParseLrc(raw);
    if (parsed.count == 0) return;

    NSString *title = MapleLrcTitle(raw);
    if (title.length == 0) {
        // Без тегов привязываем к текущему треку из now playing.
        NSDictionary *info = MPNowPlayingInfoCenter.defaultCenter.nowPlayingInfo;
        title = info[MPMediaItemPropertyTitle];
    }
    if (title.length == 0) return;

    @synchronized (gOfficialLrcByTitle) {
        gOfficialLrcByTitle[MapleNormalize(title)] = raw;
    }

    if (gTrackTitle.length && [MapleNormalize(gTrackTitle) isEqualToString:MapleNormalize(title)]) {
        dispatch_async(dispatch_get_main_queue(), ^{
            gLines = MapleParseLrc(raw);
            gLyricSource = @"official";
        });
    }
}

@end

#pragma mark - Rendering

static UIWindow *MapleKeyWindow(void) {
    for (UIWindow *w in UIApplication.sharedApplication.windows) {
        if (w.isKeyWindow) return w;
    }
    return UIApplication.sharedApplication.windows.firstObject;
}

static UIView *MapleLyricsContainer(void) {
    if (!gLyricBox) {
        gLyricBox = [[UIView alloc] initWithFrame:CGRectZero];
        gLyricBox.userInteractionEnabled = NO;
        gLyricBox.clipsToBounds = NO;

        gLyricBase = [[UILabel alloc] initWithFrame:CGRectZero];
        gLyricBase.numberOfLines = 2;
        gLyricBase.textAlignment = NSTextAlignmentCenter;
        gLyricBase.font = [UIFont systemFontOfSize:26 weight:UIFontWeightBold];
        gLyricBase.textColor = [UIColor colorWithWhite:1.0 alpha:0.36];
        gLyricBase.adjustsFontSizeToFitWidth = YES;
        gLyricBase.minimumScaleFactor = 0.6;
        gLyricBase.layer.shadowColor = UIColor.blackColor.CGColor;
        gLyricBase.layer.shadowRadius = 10;
        gLyricBase.layer.shadowOpacity = 0.9;
        gLyricBase.layer.shadowOffset = CGSizeMake(0, 1);
        [gLyricBox addSubview:gLyricBase];

        gLyricFill = [[UILabel alloc] initWithFrame:CGRectZero];
        gLyricFill.numberOfLines = 2;
        gLyricFill.textAlignment = NSTextAlignmentCenter;
        gLyricFill.font = gLyricBase.font;
        gLyricFill.textColor = [UIColor colorWithRed:1.0 green:0.86 blue:0.30 alpha:1.0];
        gLyricFill.adjustsFontSizeToFitWidth = YES;
        gLyricFill.minimumScaleFactor = 0.6;
        [gLyricBox addSubview:gLyricFill];

        gNextLine = [[UILabel alloc] initWithFrame:CGRectZero];
        gNextLine.numberOfLines = 1;
        gNextLine.textAlignment = NSTextAlignmentCenter;
        gNextLine.font = [UIFont systemFontOfSize:15 weight:UIFontWeightMedium];
        gNextLine.textColor = [UIColor colorWithWhite:1.0 alpha:0.32];
        gNextLine.adjustsFontSizeToFitWidth = YES;
        gNextLine.minimumScaleFactor = 0.7;
        [gLyricBox addSubview:gNextLine];

        gFillMask = [[UIView alloc] initWithFrame:CGRectZero];
        gFillMask.backgroundColor = UIColor.whiteColor;
        gLyricFill.maskView = gFillMask;
    }
    return gLyricBox;
}

static UIImage *MapleLoadBackground(void) {
    NSBundle *bundle = NSBundle.mainBundle;
    for (NSString *name in @[@"mod-background.jpg", @"mod-background.jpeg", @"mod-background.png"]) {
        NSString *path = [bundle pathForResource:[name stringByDeletingPathExtension] ofType:name.pathExtension];
        if (path) {
            UIImage *img = [UIImage imageWithContentsOfFile:path];
            if (img) return img;
        }
    }
    return nil;
}

static UIColor *MapleDefaultAccent(void) {
    return [UIColor colorWithRed:1.0 green:0.86 blue:0.30 alpha:1.0];
}

static UIImage *MapleArtworkImage(void) {
    MPMediaItemArtwork *artwork = MPNowPlayingInfoCenter.defaultCenter.nowPlayingInfo[MPMediaItemPropertyArtwork];
    if (!artwork) return nil;
    return [artwork imageWithSize:CGSizeMake(96, 96)];
}

static UIColor *MapleAccentFromImage(UIImage *image) {
    if (!image.CGImage) return MapleDefaultAccent();

    unsigned char pixel[4] = {0, 0, 0, 255};
    CGColorSpaceRef space = CGColorSpaceCreateDeviceRGB();
    CGContextRef ctx = CGBitmapContextCreate(pixel, 1, 1, 8, 4, space, kCGImageAlphaPremultipliedLast);
    CGColorSpaceRelease(space);
    if (!ctx) return MapleDefaultAccent();

    CGContextDrawImage(ctx, CGRectMake(0, 0, 1, 1), image.CGImage);
    CGContextRelease(ctx);

    UIColor *average = [UIColor colorWithRed:pixel[0] / 255.0 green:pixel[1] / 255.0 blue:pixel[2] / 255.0 alpha:1.0];
    CGFloat h, s, b, a;
    if (![average getHue:&h saturation:&s brightness:&b alpha:&a]) return MapleDefaultAccent();

    return [UIColor colorWithHue:h saturation:MIN(1.0, s * 1.4 + 0.25) brightness:MAX(0.72, b) alpha:1.0];
}

static UIColor *MapleShiftedColor(UIColor *color, CGFloat hueShift) {
    CGFloat h, s, b, a;
    if (![color getHue:&h saturation:&s brightness:&b alpha:&a]) return color;
    h = fmod(h + hueShift, 1.0);
    return [UIColor colorWithHue:h saturation:s brightness:b alpha:0.55];
}

static UIImage *MapleParticleImage(void) {
    UIGraphicsImageRenderer *renderer = [[UIGraphicsImageRenderer alloc] initWithSize:CGSizeMake(16, 16)];
    return [renderer imageWithActions:^(UIGraphicsImageRendererContext *context) {
        CGContextRef ctx = context.CGContext;
        CGContextSetFillColorWithColor(ctx, UIColor.whiteColor.CGColor);
        CGContextFillEllipseInRect(ctx, CGRectMake(4, 4, 8, 8));
    }];
}

static void MapleApplyAccent(void) {
    UIColor *accent = gAccentColor ?: MapleDefaultAccent();

    if (gLyricFill) {
        gLyricFill.textColor = accent;
        gLyricFill.layer.shadowColor = accent.CGColor;
        gLyricFill.layer.shadowRadius = 14;
        gLyricFill.layer.shadowOpacity = 0.65;
        gLyricFill.layer.shadowOffset = CGSizeZero;
    }

    if (gAuroraBlobs.count > 0) {
        NSArray<UIColor *> *colors = @[
            MapleShiftedColor(accent, 0.0),
            MapleShiftedColor(accent, 0.36),
            MapleShiftedColor(accent, 0.68),
        ];
        for (NSInteger i = 0; i < (NSInteger)gAuroraBlobs.count; i++) {
            CAGradientLayer *blob = gAuroraBlobs[i];
            UIColor *color = colors[i % colors.count];
            blob.colors = @[(id)color.CGColor, (id)[UIColor colorWithWhite:0.0 alpha:0.0].CGColor];
        }
    }

    if (gEmitter) {
        gEmitter.emitterCells.firstObject.color = accent.CGColor;
        gEmitter.emitterCells.firstObject.colorBlendFactor = 1.0;
    }
}

static void MapleBuildAurora(void) {
    if (gAuroraBlobs.count > 0) return;

    gAuroraBlobs = [NSMutableArray array];
    for (NSInteger i = 0; i < 3; i++) {
        CAGradientLayer *blob = [CAGradientLayer layer];
        blob.type = kCAGradientLayerRadial;
        blob.startPoint = CGPointMake(0.5, 0.5);
        blob.endPoint = CGPointMake(1.0, 1.0);
        blob.locations = @[@0.0, @1.0];
        [gAurora.layer addSublayer:blob];
        [gAuroraBlobs addObject:blob];
    }
}

static void MapleLayoutAurora(CGSize size) {
    if (gAuroraBlobs.count == 0) return;

    NSArray<NSValue *> *centers = @[
        [NSValue valueWithCGPoint:CGPointMake(size.width * 0.25, size.height * 0.28)],
        [NSValue valueWithCGPoint:CGPointMake(size.width * 0.78, size.height * 0.46)],
        [NSValue valueWithCGPoint:CGPointMake(size.width * 0.48, size.height * 0.78)],
    ];

    CGFloat sizes[3] = {size.width * 1.05, size.width * 0.95, size.width * 1.15};
    NSTimeInterval durations[3] = {22, 28, 34};

    for (NSInteger i = 0; i < (NSInteger)gAuroraBlobs.count; i++) {
        CAGradientLayer *blob = gAuroraBlobs[i];
        CGPoint center = [centers[i % centers.count] CGPointValue];
        CGFloat blobSize = sizes[i];

        blob.bounds = CGRectMake(0, 0, blobSize, blobSize);
        blob.position = center;
        blob.cornerRadius = blobSize / 2;

        if (blob.animationKeys.count == 0) {
            CABasicAnimation *drift = [CABasicAnimation animationWithKeyPath:@"position"];
            drift.fromValue = [NSValue valueWithCGPoint:center];
            drift.toValue = [NSValue valueWithCGPoint:CGPointMake(center.x + 50, center.y + 40)];
            drift.duration = durations[i];
            drift.autoreverses = YES;
            drift.repeatCount = HUGE_VALF;
            drift.timingFunction = [CAMediaTimingFunction functionWithName:kCAMediaTimingFunctionEaseInEaseOut];
            [blob addAnimation:drift forKey:@"maple-drift"];

            CABasicAnimation *pulse = [CABasicAnimation animationWithKeyPath:@"transform.scale"];
            pulse.fromValue = @0.9;
            pulse.toValue = @1.15;
            pulse.duration = durations[i] * 0.7;
            pulse.autoreverses = YES;
            pulse.repeatCount = HUGE_VALF;
            pulse.timingFunction = [CAMediaTimingFunction functionWithName:kCAMediaTimingFunctionEaseInEaseOut];
            [blob addAnimation:pulse forKey:@"maple-pulse"];
        }
    }
}

static void MapleSetupParticles(void) {
    if (gEmitter) return;

    gEmitter = [CAEmitterLayer layer];
    gEmitter.emitterShape = kCAEmitterLayerRectangle;
    gEmitter.renderMode = kCAEmitterLayerAdditive;
    gEmitter.birthRate = 1.0;

    CAEmitterCell *cell = [CAEmitterCell emitterCell];
    cell.contents = (id)MapleParticleImage().CGImage;
    cell.birthRate = 3.0;
    cell.lifetime = 18.0;
    cell.velocity = 9.0;
    cell.velocityRange = 6.0;
    cell.scale = 0.03;
    cell.scaleRange = 0.02;
    cell.alphaSpeed = -0.035;
    cell.yAcceleration = 2.0;
    cell.spin = 0.5;
    cell.spinRange = 1.0;
    gEmitter.emitterCells = @[cell];
}

static void MapleLayout(UIWindow *window) {
    if (!window) return;

    if (!gBackground) {
        gBackground = [[UIImageView alloc] initWithFrame:window.bounds];
        gBackground.contentMode = UIViewContentModeScaleAspectFill;
        gBackground.clipsToBounds = YES;
        gBackground.userInteractionEnabled = NO;
        gBackground.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;

        UIImage *img = MapleLoadBackground();
        gBackgroundImage = img;
        if (img) {
            gBackground.image = img;
        } else {
            CAGradientLayer *gradient = [CAGradientLayer layer];
            gradient.colors = @[
                (id)[UIColor colorWithRed:0.10 green:0.10 blue:0.16 alpha:1.0].CGColor,
                (id)[UIColor colorWithRed:0.06 green:0.08 blue:0.12 alpha:1.0].CGColor,
            ];
            gradient.startPoint = CGPointMake(0, 0);
            gradient.endPoint = CGPointMake(1, 1);
            [gBackground.layer addSublayer:gradient];
            gBackground.backgroundColor = [UIColor colorWithRed:0.08 green:0.08 blue:0.12 alpha:1.0];
        }

        if (img) {
            CABasicAnimation *zoom = [CABasicAnimation animationWithKeyPath:@"transform.scale"];
            zoom.fromValue = @1.0;
            zoom.toValue = @1.06;
            zoom.duration = 40;
            zoom.autoreverses = YES;
            zoom.repeatCount = HUGE_VALF;
            zoom.timingFunction = [CAMediaTimingFunction functionWithName:kCAMediaTimingFunctionEaseInEaseOut];
            [gBackground.layer addAnimation:zoom forKey:@"maple-kenburns"];
        }
    }

    if (gBackground.superview != window) {
        [window insertSubview:gBackground atIndex:0];
    }
    gBackground.frame = window.bounds;
    if (gBackground.layer.sublayers.count > 0) {
        gBackground.layer.sublayers.firstObject.frame = gBackground.bounds;
    }

    if (!gShade) {
        gShade = [[UIView alloc] initWithFrame:window.bounds];
        gShade.userInteractionEnabled = NO;
        gShade.backgroundColor = [UIColor colorWithWhite:0.0 alpha:0.44];
        gShade.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
    }
    if (gShade.superview != window) {
        [window insertSubview:gShade aboveSubview:gBackground];
    }
    gShade.frame = window.bounds;

    UIView *box = MapleLyricsContainer();
    if (box.superview != window) {
        [window addSubview:box];
    }

    CGFloat width = window.bounds.size.width - 32;
    CGFloat bottom = MAX(window.safeAreaInsets.bottom, 20) + 88;
    box.frame = CGRectMake(16, window.bounds.size.height - bottom - 100, width, 100);
    gLyricBase.frame = CGRectMake(0, 0, width, 72);
    gLyricFill.frame = gLyricBase.frame;
    gNextLine.frame = CGRectMake(0, 74, width, 20);

    if (gBackgroundImage) {
        if (!gVeil) {
            gVeil = [[UIImageView alloc] initWithFrame:window.bounds];
            gVeil.contentMode = UIViewContentModeScaleAspectFill;
            gVeil.clipsToBounds = YES;
            gVeil.userInteractionEnabled = NO;
            gVeil.image = gBackgroundImage;
            gVeil.alpha = 0.16;
        }
        if (gVeil.superview != window) [window insertSubview:gVeil belowSubview:box];
        gVeil.frame = window.bounds;
    }

    if (!gAurora) {
        gAurora = [[UIView alloc] initWithFrame:window.bounds];
        gAurora.userInteractionEnabled = NO;
        gAurora.layer.masksToBounds = YES;
        MapleBuildAurora();
    }
    if (gAurora.superview != window) [window insertSubview:gAurora belowSubview:box];
    gAurora.frame = window.bounds;
    gAurora.alpha = 0.45;
    MapleLayoutAurora(window.bounds.size);

    MapleSetupParticles();
    if (gEmitter.superlayer != gAurora.layer) [gAurora.layer addSublayer:gEmitter];
    gEmitter.frame = gAurora.bounds;
    gEmitter.emitterPosition = CGPointMake(window.bounds.size.width / 2, window.bounds.size.height * 0.45);
    gEmitter.emitterSize = CGSizeMake(window.bounds.size.width, 10);

    if (!gDebug) {
        gDebug = [[UILabel alloc] initWithFrame:CGRectZero];
        gDebug.font = [UIFont monospacedSystemFontOfSize:9 weight:UIFontWeightRegular];
        gDebug.textColor = [UIColor colorWithWhite:1.0 alpha:0.75];
        gDebug.backgroundColor = [UIColor colorWithWhite:0.0 alpha:0.45];
        gDebug.userInteractionEnabled = NO;
        gDebug.numberOfLines = 3;
        [window addSubview:gDebug];
    }
    if (gDebug.superview != window) [window addSubview:gDebug];
    gDebug.frame = CGRectMake(8, MAX(window.safeAreaInsets.top, 44) + 4, window.bounds.size.width - 16, 44);
#if !MAPLE_DEBUG
    gDebug.hidden = YES;
#endif

    MapleApplyAccent();
}

static void MapleClearOpaqueContainers(UIView *view, CGSize screen, NSInteger depth) {
    if (!view || depth > 8) return;

    if ([view isKindOfClass:UIControl.class] || [view isKindOfClass:UILabel.class] ||
        [view isKindOfClass:UIImageView.class] || [view isKindOfClass:UITextView.class] ||
        [view isKindOfClass:UIVisualEffectView.class]) {
        return;
    }

    CGFloat alpha = CGColorGetAlpha(view.backgroundColor.CGColor);
    CGFloat area = view.bounds.size.width * view.bounds.size.height;
    if (alpha > 0.9 && area > screen.width * screen.height * 0.30) {
        view.backgroundColor = UIColor.clearColor;
        view.layer.backgroundColor = UIColor.clearColor.CGColor;
    }

    for (UIView *sub in view.subviews) {
        MapleClearOpaqueContainers(sub, screen, depth + 1);
    }
}

static void MapleApplyChrome(void) {
    UIWindow *window = MapleKeyWindow();
    if (!window) return;

    window.backgroundColor = UIColor.clearColor;
    window.layer.backgroundColor = UIColor.clearColor.CGColor;

    UIViewController *vc = window.rootViewController;
    NSMutableArray<UIViewController *> *stack = [NSMutableArray array];
    while (vc) {
        [stack addObject:vc];
        if (vc.presentedViewController) {
            vc = vc.presentedViewController;
        } else if ([vc isKindOfClass:UINavigationController.class]) {
            vc = ((UINavigationController *)vc).topViewController;
        } else if ([vc isKindOfClass:UITabBarController.class]) {
            vc = ((UITabBarController *)vc).selectedViewController;
        } else {
            break;
        }
    }

    CGSize screen = window.bounds.size;
    for (UIViewController *item in stack) {
        item.view.backgroundColor = UIColor.clearColor;
        MapleClearOpaqueContainers(item.view, screen, 0);

        for (UIView *sub in item.view.subviews) {
            if ([sub isKindOfClass:UINavigationBar.class]) {
                UINavigationBar *bar = (UINavigationBar *)sub;
                bar.translucent = YES;
                [bar setBackgroundImage:[UIImage new] forBarMetrics:UIBarMetricsDefault];
                [bar setShadowImage:[UIImage new]];
                bar.backgroundColor = UIColor.clearColor;
            }
            if ([sub isKindOfClass:UITabBar.class]) {
                UITabBar *bar = (UITabBar *)sub;
                bar.translucent = YES;
                bar.backgroundImage = [UIImage new];
                bar.shadowImage = [UIImage new];
                bar.backgroundColor = UIColor.clearColor;
            }
        }
    }
}

#pragma mark - Now playing + lyrics

static void MapleResetTimeline(NSTimeInterval elapsed, double rate) {
    gBasePosition = elapsed;
    gBaseTime = CACurrentMediaTime();
    gRate = rate;
    gLastElapsed = elapsed;
}

static NSTimeInterval MapleCurrentPosition(void) {
    if (gRate <= 0.01) return gBasePosition;
    return gBasePosition + (CACurrentMediaTime() - gBaseTime) * gRate;
}

static NSInteger MapleLineIndex(void) {
    if (gLines.count == 0) return -1;

    NSTimeInterval pos = MapleCurrentPosition() * 1000.0;
    NSInteger index = 0;
    for (NSInteger i = 0; i < (NSInteger)gLines.count; i++) {
        if ([gLines[i][@"t"] doubleValue] <= pos) index = i;
        else break;
    }
    return index;
}

static NSString *MapleCurrentLineText(void) {
    NSInteger index = MapleLineIndex();
    if (index < 0) return nil;
    return gLines[index][@"s"];
}

static double MapleLineProgress(void) {
    NSInteger index = MapleLineIndex();
    if (index < 0) return 0;

    NSTimeInterval pos = MapleCurrentPosition() * 1000.0;
    double start = [gLines[index][@"t"] doubleValue];
    double end = index + 1 < (NSInteger)gLines.count ? [gLines[index + 1][@"t"] doubleValue] : start + 6000;
    double ratio = (pos - start) / MAX(1.0, end - start);
    return MIN(1.0, MAX(0.0, ratio));
}

static NSString *MapleCleanTrackTitle(NSString *title) {
    if (title.length == 0) return @"";

    NSMutableString *clean = [title mutableCopy];
    for (NSString *marker in @[@" (", @" ["]) {
        NSRange cut = [clean rangeOfString:marker];
        if (cut.location != NSNotFound) {
            [clean deleteCharactersInRange:NSMakeRange(cut.location, clean.length - cut.location)];
        }
    }

    NSRange dash = [clean rangeOfString:@" - "];
    if (dash.location != NSNotFound) {
        NSString *tail = [[clean substringFromIndex:dash.location] lowercaseString];
        if ([tail containsString:@"remaster"] || [tail containsString:@"live"] ||
            [tail containsString:@"version"] || [tail containsString:@"remix"]) {
            [clean deleteCharactersInRange:NSMakeRange(dash.location, clean.length - dash.location)];
        }
    }

    return [clean stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceCharacterSet];
}

static NSString *MapleFirstArtist(NSString *artist) {
    if (artist.length == 0) return @"";
    NSString *first = [artist componentsSeparatedByString:@","].firstObject ?: @"";
    return [first stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceCharacterSet];
}

static void MapleFetchLrclibQuery(NSString *title, NSString *artist, NSString *expectedKey, void (^done)(BOOL found)) {
    NSURLComponents *components = [NSURLComponents componentsWithString:@"https://lrclib.net/api/search"];
    components.queryItems = @[
        [NSURLQueryItem queryItemWithName:@"track_name" value:title],
        [NSURLQueryItem queryItemWithName:@"artist_name" value:(artist ?: @"")],
    ];

    NSMutableURLRequest *request = [NSMutableURLRequest requestWithURL:components.URL];
    [request setValue:@"MapleTweak/1.0 (https://github.com/George5556/YandexMusicBetaMod)" forHTTPHeaderField:@"User-Agent"];

    [[[NSURLSession sharedSession] dataTaskWithRequest:request
                                     completionHandler:^(NSData *data, NSURLResponse *response, NSError *error) {
        if (error || data.length == 0) { done(NO); return; }

        id json = [NSJSONSerialization JSONObjectWithData:data options:0 error:nil];
        if (![json isKindOfClass:NSArray.class]) { done(NO); return; }

        for (NSDictionary *item in json) {
            NSString *synced = item[@"syncedLyrics"];
            if (![synced isKindOfClass:NSString.class] || synced.length == 0) continue;

            NSString *trackName = item[@"trackName"] ?: @"";
            if ([MapleNormalize(trackName) isEqualToString:MapleNormalize(title)]) {
                dispatch_async(dispatch_get_main_queue(), ^{
                    if (![gTrackKey isEqualToString:expectedKey]) return;
                    gLines = MapleParseLrc(synced);
                    gLyricSource = @"lrclib";
                });
                done(YES);
                return;
            }
        }

        done(NO);
    }] resume];
}

static void MapleFetchLrclib(NSString *title, NSString *artist) {
    NSString *cleanTitle = MapleCleanTrackTitle(title);
    if (cleanTitle.length == 0) return;

    NSString *firstArtist = MapleFirstArtist(artist);
    NSString *guardKey = [NSString stringWithFormat:@"%@|%@", MapleNormalize(cleanTitle), MapleNormalize(firstArtist)];

    @synchronized (gLrclibTried) {
        if ([gLrclibTried containsObject:guardKey]) return;
        [gLrclibTried addObject:guardKey];
    }

    NSString *expectedKey = gTrackKey ?: @"";
    MapleFetchLrclibQuery(cleanTitle, firstArtist, expectedKey, ^(BOOL found) {
        if (found || firstArtist.length == 0) return;
        MapleFetchLrclibQuery(cleanTitle, @"", expectedKey, ^(BOOL ignored) {});
    });
}

static void MapleTick(void) {
    UIWindow *window = MapleKeyWindow();
    if (!window) return;

    MapleLayout(window);

    NSDictionary *info = MPNowPlayingInfoCenter.defaultCenter.nowPlayingInfo;
    NSString *title = info[MPMediaItemPropertyTitle];
    NSString *artist = info[MPMediaItemPropertyArtist];
    NSTimeInterval elapsed = [info[MPNowPlayingInfoPropertyElapsedPlaybackTime] doubleValue];
    double rate = [info[MPNowPlayingInfoPropertyPlaybackRate] doubleValue];

    BOOL trackChanged = title.length > 0 && ![title isEqualToString:gTrackTitle ?: @""];
    if (trackChanged) {
        gTrackTitle = title;
        gTrackArtist = artist;
        gTrackKey = [NSString stringWithFormat:@"%@|%@", MapleNormalize(title), MapleNormalize(artist ?: @"")];
        gLines = nil;
        gLyricSource = @"none";
        MapleResetTimeline(elapsed, rate);

        NSString *key = MapleNormalize(title);
        NSString *official = nil;
        @synchronized (gOfficialLrcByTitle) {
            official = gOfficialLrcByTitle[key];
        }
        if (official.length) {
            gLines = MapleParseLrc(official);
            gLyricSource = @"official";
        } else {
            MapleFetchLrclib(title, artist);
        }

        UIImage *artwork = MapleArtworkImage();
        gAccentColor = artwork ? MapleAccentFromImage(artwork) : MapleDefaultAccent();
        MapleApplyAccent();
    } else if (fabs(elapsed - gLastElapsed) > 0.05) {
        MapleResetTimeline(elapsed, rate);
    }

    NSInteger currentIndex = MapleLineIndex();
    if (currentIndex >= 0 && currentIndex + 1 < (NSInteger)gLines.count) {
        gNextLine.text = gLines[currentIndex + 1][@"s"];
    } else {
        gNextLine.text = @"";
    }

    NSString *line = MapleCurrentLineText();
    if (line.length == 0) {
        gLyricBase.text = @"";
        gLyricFill.text = @"";
        gFillMask.frame = CGRectZero;
    } else if (![gLyricBase.text isEqualToString:line]) {
        gLyricBase.text = line;
        gLyricFill.text = line;
        gFillMask.frame = CGRectZero;
        gLyricBox.alpha = 0.0;
        [UIView animateWithDuration:0.18 animations:^{
            gLyricBox.alpha = 1.0;
        }];
    }

    CGFloat width = gLyricBase.bounds.size.width;
    double progress = MapleLineProgress();
    gFillMask.frame = CGRectMake(0, 0, width * progress, gLyricBase.bounds.size.height);

#if MAPLE_DEBUG
    NSString *bgInfo = gBackgroundImage
        ? [NSString stringWithFormat:@"img %.0fx%.0f", gBackgroundImage.size.width, gBackgroundImage.size.height]
        : @"img no";

    CGFloat ar = 1.0, ag = 0.86, ab = 0.30, aa = 1.0;
    [(gAccentColor ?: MapleDefaultAccent()) getRed:&ar green:&ag blue:&ab alpha:&aa];
    NSString *accent = [NSString stringWithFormat:@"#%02X%02X%02X", (int)(ar * 255), (int)(ag * 255), (int)(ab * 255)];

    gDebug.text = [NSString stringWithFormat:@"MapleMod v0.3 %@\n%@ - %@\npos %.1f src %@ lines %lu\n%@ accent %@",
                   gLyricBox.hidden ? @"hidden" : @"on", gTrackTitle ?: @"-", gTrackArtist ?: @"-",
                   MapleCurrentPosition(), gLyricSource ?: @"-", (unsigned long)gLines.count, bgInfo, accent];
#endif
}

#pragma mark - Install

static void MapleInstall(void) {
    gOfficialLrcByTitle = [NSMutableDictionary dictionary];
    gPendingLrcUrls = [NSMutableDictionary dictionary];
    gLrclibTried = [NSMutableSet set];

    [NSURLProtocol registerClass:MapleLyricsProtocol.class];

    UINavigationBar *nav = [UINavigationBar appearance];
    [nav setBackgroundImage:[UIImage new] forBarMetrics:UIBarMetricsDefault];
    [nav setShadowImage:[UIImage new]];

    UITabBar *tab = [UITabBar appearance];
    tab.backgroundImage = [UIImage new];
    tab.shadowImage = [UIImage new];

    gRate = 1.0;

    [NSNotificationCenter.defaultCenter addObserverForName:UIWindowDidBecomeKeyNotification
                                                    object:nil
                                                     queue:NSOperationQueue.mainQueue
                                                usingBlock:^(NSNotification *note) {
        MapleApplyChrome();
    }];

    [NSNotificationCenter.defaultCenter addObserverForName:UIApplicationDidBecomeActiveNotification
                                                    object:nil
                                                     queue:NSOperationQueue.mainQueue
                                                usingBlock:^(NSNotification *note) {
        MapleApplyChrome();
    }];

    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)(1.5 * NSEC_PER_SEC)), dispatch_get_main_queue(), ^{
        MapleApplyChrome();
    });

    __block NSInteger ticks = 0;
    NSTimer *timer = [NSTimer timerWithTimeInterval:0.5 repeats:YES block:^(NSTimer *t) {
        MapleTick();
        ticks += 1;
        if (ticks % 4 == 0) MapleApplyChrome();
    }];
    [NSRunLoop.mainRunLoop addTimer:timer forMode:NSRunLoopCommonModes];
}

__attribute__((constructor)) static void MapleTweakInit(void) {
    dispatch_async(dispatch_get_main_queue(), ^{
        MapleInstall();
    });
}
