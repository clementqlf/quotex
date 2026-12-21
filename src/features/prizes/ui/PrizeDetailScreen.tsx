import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTheme } from '@/src/app/providers/ThemeContext';
import { AppText, Badge, Button, IconButton } from '@/src/shared/ui';
import { PrizeSkeleton } from '@/src/shared/ui/skeletons/PrizeSkeleton';
import { EnrichmentService } from '@/src/shared/api/EnrichmentService';
import { PrizeService } from '@/src/shared/api/PrizeService';
import { LiteraryPrize, LiteraryPrizeLaureate } from '@/src/shared/api/types';
import { AboutBlock } from '@/src/shared/ui/blocks/AboutBlock';
import { useSmartNavigation } from '@/src/shared/lib/hooks/useSmartNavigation';
import { ThemeColors, tokens as defaultTokens } from '@/src/shared/theme';
import { FlashList } from '@shopify/flash-list';
import { useFocusEffect } from 'expo-router'; import { useRouter } from '@/src/shared/navigation/useRouter';
import { ArrowLeft, Award, BookOpen } from 'lucide-react-native';
import React, { useState } from 'react';
import {
  ActivityIndicator,
  Image,
  StyleSheet,
  TouchableOpacity,
  View
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';



interface PrizeDetailScreenProps {
    prizeId?: number;
    prizeData?: string;
}

// Wikipedia and Wikidata enrichment are handled on the server side via syncPrize

export default function PrizeDetailScreen({ prizeId, prizeData }: PrizeDetailScreenProps) {
    const router = useRouter();
    const { colors, tokens = defaultTokens } = useTheme();
    const styles = React.useMemo(() => createStyles(colors, tokens), [colors, tokens]);
    const { navigateToAuthor, navigateToBook } = useSmartNavigation();
    const queryClient = useQueryClient();
    
    // State for prizeId resolution (in case we need to sync from prizeData)
    const [resolvedPrizeId, setResolvedPrizeId] = useState<number | undefined>(prizeId);
    const [isEnriching, setIsEnriching] = useState(false);
    const [isFetchingMore, setIsFetchingMore] = useState(false);
    const [hasMore, setHasMore] = useState(true);
    const BATCH_SIZE = 25;
    // Use TanStack Query for prize data
    const { data: prize, isLoading: isLoadingQuery } = useQuery({
      queryKey: ['prize', resolvedPrizeId],
      queryFn: () => PrizeService.getById(resolvedPrizeId!),
      enabled: !!resolvedPrizeId,
      retry: 2
    });
    
    // Combine loading states
    const isLoading = isLoadingQuery || isEnriching;

    /**
     * Fire-and-forget: enrich laureate books that have no cover.
     * Each successful response patches the local prize state immediately
     * without any reload or loading indicator.
     */
    const enrichMissingCovers = React.useCallback(async (laureates: LiteraryPrizeLaureate[]) => {
        const booksToEnrich = laureates.filter(l => l.book?.id && !l.book.cover);
        const concurrency = 3;

        for (let offset = 0; offset < booksToEnrich.length; offset += concurrency) {
            const batch = booksToEnrich.slice(offset, offset + concurrency);
            await Promise.all(batch.map(async laureate => {
                const bookId = laureate.book!.id!;
                try {
                    const result = await EnrichmentService.enrichBookCover(bookId);
                    if (result.status === 'cooldown' || !resolvedPrizeId) return;
                    const cover = result.data.cover;
                    if (!cover) return;

                    queryClient.setQueryData<LiteraryPrize | undefined>(
                        ['prize', resolvedPrizeId],
                        prev => {
                            if (!prev) return prev;
                            return {
                                ...prev,
                                laureates: prev.laureates?.map(l =>
                                    l.book?.id === bookId
                                        ? { ...l, book: { ...l.book!, cover } }
                                        : l
                                ),
                            };
                        }
                    );
                } catch (error) {
                    console.warn(`[PrizeDetail] Enrich failed for book ${bookId}:`, error);
                }
            }));
        }
    }, [resolvedPrizeId, queryClient]);

    // Handle prizeData sync to get prizeId
    useFocusEffect(
        React.useCallback(() => {
            const syncAndFetch = async () => {
                if (!resolvedPrizeId && prizeData) {
                    try {
                        setIsEnriching(true);
                        console.log('[PrizeDetail] Prize not found locally, importing from search data...');
                        const pData = JSON.parse(prizeData);
                        const result = await PrizeService.syncPrize({ prizeUri: pData.uri || pData.inventaireUri });
                        if (result && result.success) {
                            setResolvedPrizeId(result.prizeId);
                        }
                    } catch (error) {
                        console.error('[PrizeDetail] Failed to sync prize:', error);
                    } finally {
                        setIsEnriching(false);
                    }
                }
            };
            syncAndFetch();
        }, [resolvedPrizeId, prizeData])
    );
    
    // Enrich prize data after it's loaded
    useFocusEffect(
        React.useCallback(() => {
            if (!prize) return;
            
            const enrich = async () => {
                if (!prize.laureates) return;
                
                try {
                    // Enrich missing covers
                    enrichMissingCovers(prize.laureates);
                    
                    // If description is missing/too short, or metadata is missing, sync in background
                    const currentDesc = prize.description || '';
                    const needsDescription = currentDesc.length < 50 || currentDesc.toLowerCase() === 'prix littéraire français';
                    const needsMetadata = !prize.inceptionYear || !prize.founder;
                    const needsLaureates = !prize.laureates || prize.laureates.length === 0;

                    if (
                        resolvedPrizeId &&
                        prize.inventaireUri &&
                        (needsDescription || needsMetadata || needsLaureates)
                    ) {
                        console.log('[PrizeDetail] Prize missing full metadata or description in DB, triggering backend sync...');
                        EnrichmentService.syncPrizeMetadata(prize.inventaireUri)
                            .then(result => {
                                if (
                                    (result.status !== 'completed' && result.status !== 'deduplicated') ||
                                    result.data.skipped
                                ) return;
                                console.log('[PrizeDetail] Sync completed, invalidating query cache...');
                                return queryClient.invalidateQueries({ queryKey: ['prize', resolvedPrizeId] });
                            })
                            .catch(error => console.warn('[PrizeDetail] Background sync for metadata enrichment failed:', error));
                    }
                } catch (error) {
                    console.error('[PrizeDetail] Failed to enrich prize:', error);
                }
            };
            enrich();
        }, [prize, enrichMissingCovers, resolvedPrizeId, queryClient])
    );

    const loadNextBatch = async () => {
        if (isFetchingMore || !hasMore || !prize?.inventaireUri || !resolvedPrizeId) return;

        setIsFetchingMore(true);
        try {
            const currentOffset = prize.laureates?.length || 0;
            console.log(`[PrizeDetail] Loading next batch starting from offset: ${currentOffset}`);
            
            const res = await PrizeService.syncPrize({
                prizeUri: prize.inventaireUri,
                offset: currentOffset,
                limit: BATCH_SIZE
            });

            const laureatesCount = res?.laureatesCount ?? 0;
            if (res && laureatesCount > 0) {
                // Invalidate query to force refetch with new laureates
                await queryClient.invalidateQueries({ queryKey: ['prize', resolvedPrizeId] });
                
                // Get the updated prize data
                const updatedPrize = await PrizeService.getById(resolvedPrizeId);
                
                // Proactively trigger background covers enrichment for the new batch
                if (updatedPrize?.laureates) {
                    enrichMissingCovers(updatedPrize.laureates);
                }
                
                // If Wikidata has no more items, disable future scrolling requests
                if (res.hasMore === false || laureatesCount < BATCH_SIZE) {
                    setHasMore(false);
                }
            } else {
                setHasMore(false);
            }
        } catch (error) {
            console.error('[PrizeDetail] Failed to load next batch:', error);
        } finally {
            setIsFetchingMore(false);
        }
    };

    if (isLoading) {
        return (
            <SafeAreaView style={styles.container}>
                <View style={styles.header}>
                    <IconButton
                        icon={<ArrowLeft size={24} color={colors.text} />}
                        onPress={() => router.back()}
                        accessibilityLabel="Retour"
                        testID="back-button"
                    />
                    <AppText style={styles.headerTitle} numberOfLines={1}>Prix Littéraire</AppText>
                </View>
                <PrizeSkeleton colors={colors} />
            </SafeAreaView>
        );
    }

    if (!prize) {
        return (
            <View style={[styles.container, styles.centerContainer]}>
                <AppText style={styles.errorText}>Prix non trouvé.</AppText>
                <Button
                    title="Retour"
                    onPress={() => router.back()}
                    testID="back-button"
                />
            </View>
        );
    }

    const renderLaureate = ({ item }: { item: LiteraryPrizeLaureate }) => {
        const authorName = item.author?.name || '';
        const authorInventaireUri = item.author?.inventaireUri;
        const bookInventaireUri = item.book?.inventaireUri;
        const coverUrl = item.book?.cover || null;

        return (
            <View style={styles.laureateCard}>
                <View style={styles.laureateCardContent}>
                    {/* Cover */}
                    <TouchableOpacity
                        onPress={() => item.book ? navigateToBook(item.book.id ?? item.book.title, bookInventaireUri) : null}
                        disabled={!item.book}
                        accessible={true}
                        accessibilityLabel={item.book ? `Voir les détails du livre : ${item.book.title}` : "Livre non renseigné"}
                        accessibilityRole="button"
                        testID="laureate-book-cover"
                    >
                        {coverUrl ? (
                            <Image source={{ uri: coverUrl }} style={styles.laureateCover} />
                        ) : (
                            <View style={styles.laureateCoverPlaceholder}>
                                <BookOpen size={24} color={colors.textTertiary} />
                            </View>
                        )}
                    </TouchableOpacity>

                    {/* Info */}
                    <View style={styles.laureateCardInfo}>
                        <View style={styles.laureateCardHeader}>
                            <View style={{ flex: 1, marginRight: 8 }}>
                                {item.book?.title ? (
                                    <TouchableOpacity
                                        onPress={() => navigateToBook(item.book!.id ?? item.book!.title, bookInventaireUri)}
                                        accessible={true}
                                        accessibilityLabel={`Voir les détails du livre : ${item.book.title}`}
                                        accessibilityRole="button"
                                        testID="laureate-book-title"
                                    >
                                        <AppText style={styles.laureateBookTitle} numberOfLines={2}>
                                            {item.book.title}
                                        </AppText>
                                    </TouchableOpacity>
                                ) : authorName ? (
                                    <TouchableOpacity
                                        onPress={() => navigateToAuthor(authorName, authorInventaireUri)}
                                        accessible={true}
                                        accessibilityLabel={`Voir les œuvres de ${authorName}`}
                                        accessibilityRole="button"
                                        testID="laureate-author-works"
                                    >
                                        <AppText style={styles.laureateBookTitle} numberOfLines={2}>
                                            Voir les œuvres de {authorName}
                                        </AppText>
                                    </TouchableOpacity>
                                ) : (
                                    <AppText style={styles.laureateBookTitle}>Œuvre non renseignée</AppText>
                                )}
                            </View>
                            <Badge variant="secondary" label={item.year.toString()} />
                        </View>

                        <TouchableOpacity
                            onPress={() => navigateToAuthor(authorName, authorInventaireUri)}
                            accessible={true}
                            accessibilityLabel={`Voir le profil de l'auteur : ${authorName}`}
                            accessibilityRole="button"
                            testID="laureate-author-name"
                        >
                            <AppText style={styles.laureateAuthorName}>{authorName}</AppText>
                        </TouchableOpacity>
                    </View>
                </View>
            </View>
        );
    };

    return (
        <SafeAreaView style={styles.container}>
            <View style={styles.header}>
                <IconButton
                    icon={<ArrowLeft size={24} color={colors.text} />}
                    onPress={() => router.back()}
                    accessibilityLabel="Retour"
                    testID="back-button"
                />
                <AppText style={styles.headerTitle} numberOfLines={1}>Prix Littéraire</AppText>
            </View>

            <FlashList
                data={prize.laureates?.sort((a, b) => b.year - a.year) || []}
                keyExtractor={(item) => item.id.toString()}
                renderItem={renderLaureate}
                removeClippedSubviews={true}
                onEndReached={loadNextBatch}
                onEndReachedThreshold={0.5}
                ListFooterComponent={
                    isFetchingMore ? (
                        <View style={styles.footerLoader}>
                            <ActivityIndicator size="small" color={colors.primary} />
                        </View>
                    ) : null
                }
                ListHeaderComponent={
                    <View style={styles.prizeHeaderContainer}>
                        <View style={styles.prizeHeader}>
                            <View style={styles.prizeImageContainer}>
                                {prize.image ? (
                                    <Image source={{ uri: prize.image }} style={styles.prizeImage} />
                                ) : (
                                    <Award size={48} color={colors.primary} />
                                )}
                            </View>
                            <AppText style={styles.prizeName}>{prize.name}</AppText>
                        </View>

                        <AboutBlock
                            type="prize"
                            prize={prize}
                        />
                        
                        <View style={styles.divider} />
                        <AppText style={styles.palmaresTitle}>Palmarès</AppText>
                    </View>
                }
                contentContainerStyle={styles.listContent}
            />
        </SafeAreaView>
    );
}

const createStyles = (colors: ThemeColors, tokens: any) => StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: colors.background,
    },
    centerContainer: {
        justifyContent: 'center',
        alignItems: 'center',
    },
    header: {
        flexDirection: 'row',
        alignItems: 'center',
        padding: tokens.spacing.md,
        gap: tokens.spacing.md,
        borderBottomWidth: 1,
        borderBottomColor: colors.border,
    },
    backButton: {
        padding: tokens.spacing.xs,
    },
    headerTitle: {
        fontSize: tokens.typography.fontSize.lg,
        fontWeight: tokens.typography.fontWeight.semibold,
        color: colors.text,
        flex: 1,
    },
    prizeHeaderContainer: {
        paddingHorizontal: tokens.spacing.md,
        paddingTop: tokens.spacing.sm,
    },
    prizeHeader: {
        alignItems: 'center',
        paddingVertical: tokens.spacing.lg,
    },
    prizeImageContainer: {
        width: 100,
        height: 100,
        borderRadius: 50,
        backgroundColor: colors.primaryLight,
        justifyContent: 'center',
        alignItems: 'center',
        marginBottom: tokens.spacing.md,
        overflow: 'hidden',
    },
    prizeImage: {
        width: '100%',
        height: '100%',
        resizeMode: 'cover',
    },
    prizeName: {
        fontSize: tokens.typography.fontSize.xxl,
        fontWeight: tokens.typography.fontWeight.bold,
        color: colors.text,
        textAlign: 'center',
        marginBottom: tokens.spacing.sm,
    },
    section: {
        backgroundColor: colors.surface,
        borderWidth: 1,
        borderColor: colors.surfaceHighlight,
        borderRadius: tokens.radii.lg,
        padding: tokens.spacing.md,
        marginBottom: tokens.spacing.lg,
    },
    sectionHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: tokens.spacing.sm,
        marginBottom: tokens.spacing.sm + 4,
    },
    sectionTitle: {
        fontSize: tokens.typography.fontSize.sm,
        fontWeight: tokens.typography.fontWeight.semibold,
        color: colors.text,
    },
    prizeDesc: {
        fontSize: tokens.typography.fontSize.sm,
        lineHeight: tokens.typography.lineHeight.md - 2,
        color: colors.textSecondary,
    },
    detailContainerSection: {
        backgroundColor: colors.surface,
        borderWidth: 1,
        borderColor: colors.surfaceHighlight,
        borderRadius: tokens.radii.lg,
        padding: tokens.spacing.md,
        marginBottom: tokens.spacing.lg,
    },
    detailsContainer: {
        flexDirection: 'row',
        gap: tokens.spacing.sm + 4,
    },
    detailItem: {
        flex: 1,
        alignItems: 'center',
        gap: tokens.spacing.xs + 2,
    },
    detailLabel: {
        fontSize: tokens.typography.fontSize.xs,
        color: colors.textTertiary,
        fontWeight: tokens.typography.fontWeight.medium,
    },
    detailValue: {
        fontSize: tokens.typography.fontSize.xs + 1,
        color: colors.text,
        fontWeight: tokens.typography.fontWeight.semibold,
        textAlign: 'center',
    },
    divider: {
        height: 1,
        backgroundColor: colors.border,
        width: '100%',
        marginVertical: tokens.spacing.lg,
    },
    palmaresTitle: {
        fontSize: tokens.typography.fontSize.lg,
        fontWeight: tokens.typography.fontWeight.bold,
        color: colors.text,
        alignSelf: 'flex-start',
        marginBottom: tokens.spacing.md,
    },
    listContent: {
        paddingBottom: tokens.spacing.xxl,
    },
    footerLoader: {
        paddingVertical: tokens.spacing.xl - 12,
        alignItems: 'center',
        justifyContent: 'center',
    },
    laureateCard: {
        backgroundColor: colors.surface,
        borderRadius: tokens.radii.md,
        marginHorizontal: tokens.spacing.md,
        marginBottom: tokens.spacing.sm + 4,
        borderWidth: 1,
        borderColor: colors.surfaceHighlight,
        overflow: 'hidden',
    },
    laureateCardContent: {
        flexDirection: 'row',
        padding: tokens.spacing.sm + 4,
    },
    laureateCover: {
        width: 60,
        height: 90,
        borderRadius: tokens.radii.xs,
        backgroundColor: colors.surfaceHighlight,
    },
    laureateCoverPlaceholder: {
        width: 60,
        height: 90,
        borderRadius: tokens.radii.xs,
        backgroundColor: colors.surfaceHighlight,
        justifyContent: 'center',
        alignItems: 'center',
        borderWidth: 1,
        borderColor: colors.border,
    },
    laureateCardInfo: {
        flex: 1,
        marginLeft: tokens.spacing.md,
        justifyContent: 'center',
    },
    laureateCardHeader: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'flex-start',
        marginBottom: tokens.spacing.xs,
    },
    laureateAuthorName: {
        fontSize: tokens.typography.fontSize.sm,
        color: colors.primary,
        marginTop: 2,
    },
    yearBadge: {
        backgroundColor: colors.surfaceHighlight,
        paddingHorizontal: tokens.spacing.sm,
        paddingVertical: 2,
        borderRadius: tokens.radii.xs,
    },
    yearBadgeText: {
        fontSize: tokens.typography.fontSize.xs,
        fontWeight: tokens.typography.fontWeight.bold,
        color: colors.textTertiary,
    },
    laureateBookTitle: {
        fontSize: tokens.typography.fontSize.md,
        fontWeight: tokens.typography.fontWeight.semibold,
        color: colors.text,
    },
    errorText: {
        fontSize: tokens.typography.fontSize.md,
        color: colors.textSecondary,
        marginBottom: tokens.spacing.md,
    },
    backButtonInline: {
        paddingVertical: tokens.spacing.sm,
        paddingHorizontal: tokens.spacing.md,
        backgroundColor: colors.primary,
        borderRadius: tokens.radii.sm,
    },
    backButtonText: {
        color: '#FFFFFF',
        fontWeight: tokens.typography.fontWeight.semibold,
    }
});
