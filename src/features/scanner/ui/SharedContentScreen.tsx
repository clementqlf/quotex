import { TextBlock, TextElement } from '@react-native-ml-kit/text-recognition';
import { useLocalSearchParams } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Modal, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { PhotoFile } from 'react-native-vision-camera';

import { useTabIndex } from '@/src/app/providers/TabContext';
import { useTheme } from '@/src/app/providers/ThemeContext';
import { useAddQuoteFlow } from '@/src/features/quote/model';
import { isValidShareToken } from '@/src/shared/lib/shareDeepLink';
import { useRouter } from '@/src/shared/navigation/useRouter';
import { AppText, Button } from '@/src/shared/ui';
import ScanPreviewModal from '@/src/shared/ui/modals/ScanPreviewModal';
import { scanService } from '../api/ScanService';
import { acknowledgeSharedPayload, consumeSharedPayload } from '../model/shareStore';
import ScanWorkflow from './ScanWorkflow';

type SharedScanResult = {
  photo: PhotoFile;
  ocrElements: TextElement[];
  ocrBlocks: TextBlock[];
  normalizedSize: { width: number; height: number } | null;
};

const acknowledgeQuietly = async (token: string) => {
  try {
    await acknowledgeSharedPayload(token);
  } catch (error) {
    console.warn('[SharedContentScreen] Payload cleanup failed:', error);
  }
};

export default function SharedContentScreen() {
  const { colors } = useTheme();
  const router = useRouter();
  const params = useLocalSearchParams();
  const { setTabIndex, setPage } = useTabIndex();
  const { saveScannedQuote } = useAddQuoteFlow();
  const tokenParam = Array.isArray(params.token) ? params.token[0] : params.token;
  const token = isValidShareToken(tokenParam) ? tokenParam : null;

  const [sharedText, setSharedText] = useState<string | null>(null);
  const [scanResult, setScanResult] = useState<SharedScanResult | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const close = useCallback(() => {
    router.replace('/(app)');
  }, [router]);

  const handleClose = useCallback(() => {
    if (token) {
      void acknowledgeQuietly(token);
    }
    close();
  }, [close, token]);

  useEffect(() => {
    let cancelled = false;

    const loadSharedContent = async () => {
      setSharedText(null);
      setScanResult(null);
      setErrorMessage(null);

      if (!token) {
        setErrorMessage('Aucun contenu partagé valide n’a été transmis à Quotex.');
        setIsAnalyzing(false);
        return;
      }

      setIsAnalyzing(true);

      try {
        const payload = await consumeSharedPayload(token);
        if (cancelled) return;

        if (payload.kind === 'text') {
          setSharedText(payload.text);
          return;
        }

        const result = await scanService.capturePhotoAndRecognize({
          path: payload.imagePath,
          width: 0,
          height: 0,
          isRawPhoto: false,
          orientation: 'portrait',
          isMirrored: false,
        } as PhotoFile);

        if (!result.success || !result.photo || !result.ocrResult) {
          throw new Error(result.error || 'Aucun texte n’a été détecté sur cette image.');
        }

        if (cancelled) {
          await scanService.cleanupPhoto(result.photo);
          return;
        }

        setScanResult({
          photo: result.photo,
          ocrElements: result.ocrResult.elements,
          ocrBlocks: result.ocrResult.blocks || [],
          normalizedSize: result.ocrResult.normalizedSize || null,
        });
      } catch (error) {
        if (!cancelled) {
          setErrorMessage(
            error instanceof Error
              ? error.message
              : 'Impossible d’ouvrir le contenu partagé.'
          );
        }
      } finally {
        if (!cancelled) {
          setIsAnalyzing(false);
        }
      }
    };

    loadSharedContent();

    return () => {
      cancelled = true;
    };
  }, [reloadKey, token]);

  const handleWorkflowReset = useCallback(() => {
    const photo = scanResult?.photo;
    setScanResult(null);
    if (photo) {
      scanService.cleanupPhoto(photo).catch(() => {});
    }
    if (token) {
      void acknowledgeQuietly(token);
    }
    close();
  }, [close, scanResult, token]);

  const handleWorkflowSave = useCallback(
    async (text: string, book?: string | null, author?: string | null) => {
      const result = await saveScannedQuote(text, book, author);
      if (result.success) {
        setTabIndex(0);
        setPage?.(0);
      }
      return result;
    },
    [saveScannedQuote, setPage, setTabIndex]
  );

  const handlePreviewConfirm = useCallback(
    async (text: string, book: string, author: string) => {
      const result = await saveScannedQuote(text, book, author);
      if (result.success) {
        setTabIndex(0);
        setPage?.(0);
        if (token) {
          await acknowledgeQuietly(token);
        }
        close();
      } else {
        Alert.alert('Erreur', result.error || 'Impossible d’enregistrer la citation.');
      }
    },
    [close, saveScannedQuote, setPage, setTabIndex, token]
  );

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      {isAnalyzing ? (
        <View style={styles.statusContainer}>
          <ActivityIndicator size="large" color={colors.primary} />
          <AppText style={[styles.statusText, { color: colors.text }]}>
            Analyse du contenu partagé...
          </AppText>
        </View>
      ) : errorMessage ? (
        <View style={styles.statusContainer}>
          <AppText style={[styles.errorText, { color: colors.text }]}>{errorMessage}</AppText>
          <View style={styles.errorActions}>
            <Button
              title="Réessayer"
              variant="primary"
              onPress={() => setReloadKey((key) => key + 1)}
            />
            <Button title="Fermer" variant="secondary" onPress={handleClose} />
          </View>
        </View>
      ) : (
        <View style={styles.statusContainer}>
          <AppText style={[styles.statusText, { color: colors.text }]}>
            {sharedText ? 'Aperçu de la citation' : 'Sélectionnez le texte à conserver'}
          </AppText>
        </View>
      )}

      {scanResult && (
        <Modal
          visible
          transparent
          animationType="fade"
          onRequestClose={handleWorkflowReset}
        >
          <ScanWorkflow
            photo={scanResult.photo}
            ocrElements={scanResult.ocrElements}
            ocrBlocks={scanResult.ocrBlocks}
            normalizedSize={scanResult.normalizedSize}
            isGallery
            onReset={handleWorkflowReset}
            onSave={handleWorkflowSave}
          />
        </Modal>
      )}

      <ScanPreviewModal
        visible={!!sharedText}
        onClose={handleClose}
        onConfirm={handlePreviewConfirm}
        scannedText={sharedText || ''}
        confirmButtonText="Enregistrer"
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  statusContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 20,
    padding: 32,
  },
  statusText: {
    fontSize: 16,
    textAlign: 'center',
  },
  errorText: {
    fontSize: 16,
    lineHeight: 24,
    textAlign: 'center',
  },
  errorActions: {
    flexDirection: 'row',
    gap: 12,
  },
});
