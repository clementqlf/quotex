#import <React/RCTBridgeModule.h>
#import <dispatch/dispatch.h>

static NSString * const QuotexShareAppGroup = @"group.com.quotex.mobile";
static NSString * const QuotexShareDirectory = @"QuotexShare";
static NSString * const QuotexShareErrorDomain = @"QuotexShareModule";

@interface QuotexShareModule : NSObject <RCTBridgeModule>
@end

@implementation QuotexShareModule

RCT_EXPORT_MODULE(QuotexShareModule)

+ (BOOL)requiresMainQueueSetup
{
    return NO;
}

- (NSError *)errorWithDescription:(NSString *)description code:(NSInteger)code
{
    return [NSError errorWithDomain:QuotexShareErrorDomain
                               code:code
                           userInfo:@{NSLocalizedDescriptionKey: description}];
}

- (BOOL)isValidToken:(NSString *)token
{
    if (![token isKindOfClass:[NSString class]] || token.length == 0) {
        return NO;
    }

    static NSRegularExpression *pattern = nil;
    static dispatch_once_t onceToken;
    dispatch_once(&onceToken, ^{
        pattern = [NSRegularExpression regularExpressionWithPattern:@"^[A-Fa-f0-9]{8}-[A-Fa-f0-9]{4}-[A-Fa-f0-9]{4}-[A-Fa-f0-9]{4}-[A-Fa-f0-9]{12}$"
                                                           options:0
                                                             error:nil];
    });

    NSRange range = NSMakeRange(0, token.length);
    return [pattern firstMatchInString:token options:0 range:range] != nil;
}

- (NSURL *)shareDirectoryWithError:(NSError **)error
{
    NSURL *container = [[NSFileManager defaultManager]
        containerURLForSecurityApplicationGroupIdentifier:QuotexShareAppGroup];
    if (!container) {
        if (error) {
            *error = [self errorWithDescription:@"L’App Group Quotex est indisponible." code:1];
        }
        return nil;
    }

    NSURL *directory = [container URLByAppendingPathComponent:QuotexShareDirectory isDirectory:YES];
    NSError *directoryError = nil;
    if (![[NSFileManager defaultManager] createDirectoryAtURL:directory
                                  withIntermediateDirectories:YES
                                                   attributes:nil
                                                        error:&directoryError]) {
        if (error) {
            *error = directoryError;
        }
        return nil;
    }

    return directory;
}

- (NSURL *)payloadURLForToken:(NSString *)token error:(NSError **)error
{
    if (![self isValidToken:token]) {
        if (error) {
            *error = [self errorWithDescription:@"identifiant de partage invalide." code:2];
        }
        return nil;
    }

    NSURL *directory = [self shareDirectoryWithError:error];
    if (!directory) {
        return nil;
    }

    NSString *fileName = [NSString stringWithFormat:@"payload-%@.json", token];
    return [directory URLByAppendingPathComponent:fileName isDirectory:NO];
}

- (BOOL)isImageName:(NSString *)imageName forToken:(NSString *)token
{
    if (![imageName isKindOfClass:[NSString class]] ||
        ![imageName isEqualToString:imageName.lastPathComponent]) {
        return NO;
    }

    NSString *prefix = [NSString stringWithFormat:@"image-%@.", token];
    if (![imageName hasPrefix:prefix]) {
        return NO;
    }

    NSString *extension = imageName.pathExtension;
    NSString *expectedName = [prefix stringByAppendingString:extension];
    return [imageName isEqualToString:expectedName] &&
        ([extension isEqualToString:@"jpg"] || [extension isEqualToString:@"png"]);
}

- (NSDictionary *)readPayloadForToken:(NSString *)token error:(NSError **)error
{
    NSURL *payloadURL = [self payloadURLForToken:token error:error];
    if (!payloadURL) {
        return nil;
    }

    NSData *data = [NSData dataWithContentsOfURL:payloadURL options:0 error:error];
    if (!data) {
        return nil;
    }

    NSError *jsonError = nil;
    id object = [NSJSONSerialization JSONObjectWithData:data options:0 error:&jsonError];
    if (!object) {
        if (error) {
            *error = jsonError;
        }
        return nil;
    }

    if (![object isKindOfClass:[NSDictionary class]]) {
        if (error) {
            *error = [self errorWithDescription:@"Le contenu partagé est invalide." code:3];
        }
        return nil;
    }

    NSDictionary *payload = (NSDictionary *)object;
    NSNumber *version = payload[@"version"];
    if (![version isKindOfClass:[NSNumber class]] || version.integerValue != 1) {
        if (error) {
            *error = [self errorWithDescription:@"Version de partage non prise en charge." code:4];
        }
        return nil;
    }

    NSString *kind = payload[@"kind"];
    if (![kind isKindOfClass:[NSString class]]) {
        if (error) {
            *error = [self errorWithDescription:@"Type de contenu partagé invalide." code:8];
        }
        return nil;
    }
    if ([kind isEqualToString:@"text"]) {
        NSString *text = payload[@"text"];
        NSString *trimmed = [text isKindOfClass:[NSString class]]
            ? [text stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceAndNewlineCharacterSet]]
            : @"";
        if (trimmed.length == 0) {
            if (error) {
                *error = [self errorWithDescription:@"Le texte partagé est vide." code:5];
            }
            return nil;
        }

        return @{ @"token": token, @"kind": @"text", @"text": text };
    }

    if ([kind isEqualToString:@"image"]) {
        NSString *imageName = payload[@"imageName"];
        if (![self isImageName:imageName forToken:token]) {
            if (error) {
                *error = [self errorWithDescription:@"Nom d’image partagé invalide." code:6];
            }
            return nil;
        }

        NSURL *directory = [self shareDirectoryWithError:error];
        if (!directory) {
            return nil;
        }
        NSURL *imageURL = [directory URLByAppendingPathComponent:imageName isDirectory:NO];
        if (![[NSFileManager defaultManager] fileExistsAtPath:imageURL.path]) {
            if (error) {
                *error = [self errorWithDescription:@"L’image partagée est introuvable." code:7];
            }
            return nil;
        }

        return @{ @"token": token, @"kind": @"image", @"imagePath": imageURL.path };
    }

    if (error) {
        *error = [self errorWithDescription:@"Type de contenu partagé inconnu." code:8];
    }
    return nil;
}

RCT_EXPORT_METHOD(consumeSharedPayload:(NSString *)token
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
{
    NSError *error = nil;
    NSDictionary *payload = [self readPayloadForToken:token error:&error];
    if (payload) {
        resolve(payload);
    } else {
        reject(@"E_SHARE_PAYLOAD", error.localizedDescription, error);
    }
}

RCT_EXPORT_METHOD(acknowledgeSharedPayload:(NSString *)token
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
{
    if (![self isValidToken:token]) {
        NSError *error = [self errorWithDescription:@"identifiant de partage invalide." code:2];
        reject(@"E_SHARE_ACK", error.localizedDescription, error);
        return;
    }

    NSError *error = nil;
    NSURL *directory = [self shareDirectoryWithError:&error];
    if (!directory) {
        reject(@"E_SHARE_ACK", error.localizedDescription, error);
        return;
    }

    NSError *listingError = nil;
    NSArray<NSURL *> *files = [[NSFileManager defaultManager]
        contentsOfDirectoryAtURL:directory
      includingPropertiesForKeys:nil
                         options:0
                           error:&listingError];
    if (!files) {
        reject(@"E_SHARE_ACK", listingError.localizedDescription, listingError);
        return;
    }

    NSString *payloadName = [NSString stringWithFormat:@"payload-%@.json", token];
    for (NSURL *file in files) {
        NSString *name = file.lastPathComponent;
        BOOL isPayload = [name isEqualToString:payloadName];
        BOOL isImage = [self isImageName:name forToken:token];
        if (!isPayload && !isImage) {
            continue;
        }

        NSError *deleteError = nil;
        if (![[NSFileManager defaultManager] removeItemAtURL:file error:&deleteError] &&
            deleteError.code != NSFileNoSuchFileError) {
            reject(@"E_SHARE_ACK", deleteError.localizedDescription, deleteError);
            return;
        }
    }

    resolve(@YES);
}

@end
