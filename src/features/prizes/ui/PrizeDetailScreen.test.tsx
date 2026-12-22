import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, waitFor } from '@testing-library/react-native';
import React from 'react';
import PrizeDetailScreen from './PrizeDetailScreen';
import { PrizeService } from '@/src/shared/api/PrizeService';
import { httpClient } from '@/src/shared/api/HttpClient';

jest.mock('expo-router', () => ({
  useFocusEffect: jest.requireActual('react').useEffect,
}));

jest.mock('@/src/app/providers/ThemeContext', () => ({
  useTheme: () => ({
    colors: {
      primary: '#000',
      primaryLight: '#eee',
      text: '#000',
      textSecondary: '#666',
      textTertiary: '#999',
      surface: '#fff',
      surfaceHighlight: '#eee',
      border: '#ccc',
      background: '#fff',
    },
    tokens: {
      spacing: { xs: 4, sm: 8, md: 16, lg: 24 },
      typography: {
        fontSize: { sm: 12, lg: 18, xxl: 24 },
        fontWeight: { semibold: '600', bold: '700' },
        lineHeight: { md: 20 },
      },
      radii: { lg: 12 },
    },
  }),
}));

jest.mock('@/src/shared/navigation/useRouter', () => ({
  useRouter: () => ({ back: jest.fn() }),
}));

jest.mock('@/src/shared/lib/hooks/useSmartNavigation', () => ({
  useSmartNavigation: () => ({
    navigateToAuthor: jest.fn(),
    navigateToBook: jest.fn(),
  }),
}));

jest.mock('@/src/shared/api/PrizeService', () => ({
  PrizeService: {
    getById: jest.fn(),
    syncPrize: jest.fn(),
  },
}));

jest.mock('@/src/shared/api/HttpClient', () => ({
  httpClient: { post: jest.fn() },
}));

jest.mock('@/src/shared/ui', () => {
  const React = jest.requireActual('react');
  const { Text } = jest.requireActual('react-native');
  return {
    AppText: ({ children, ...props }: React.ComponentProps<typeof Text>) =>
      React.createElement(Text, props, children),
    Badge: () => null,
    Button: () => null,
    IconButton: () => null,
  };
});

jest.mock('@/src/shared/ui/skeletons/PrizeSkeleton', () => ({
  PrizeSkeleton: () => null,
}));

jest.mock('@/src/shared/ui/blocks/AboutBlock', () => ({
  AboutBlock: () => null,
}));

jest.mock('@shopify/flash-list', () => {
  const React = jest.requireActual('react');
  const { View } = jest.requireActual('react-native');
  return {
    FlashList: ({ ListHeaderComponent }: { ListHeaderComponent: React.ReactNode }) =>
      React.createElement(View, null, ListHeaderComponent),
  };
});

jest.mock('lucide-react-native', () => {
  const React = jest.requireActual('react');
  const { View } = jest.requireActual('react-native');
  const Icon = () => React.createElement(View);
  return { ArrowLeft: Icon, Award: Icon, BookOpen: Icon };
});

describe('PrizeDetailScreen enrichment', () => {
  it('does not repeat prize sync or book enrichment after query invalidation', async () => {
    const prize = {
      id: 42,
      name: 'Prix littéraire',
      description: 'Description courte',
      inceptionYear: null,
      founder: null,
      inventaireUri: 'wd:Q42',
      laureates: [
        {
          id: 1,
          prizeId: 42,
          year: 2025,
          author: {
            name: 'Auteur',
            description: '',
            image: '',
            birthDate: '',
            nationality: '',
          },
          book: {
            id: 8980,
            title: 'Livre',
            description: '',
            year: 0,
            pages: 0,
            author: 'Auteur',
            rating: 0,
            genre: '',
            cover: '',
          },
        },
      ],
    };
    const getById = jest.mocked(PrizeService.getById);
    const syncPrize = jest.mocked(PrizeService.syncPrize);
    const enrichBook = jest.mocked(httpClient.post);
    getById.mockImplementation(async () => ({ ...prize }));
    syncPrize.mockResolvedValue({ success: true });
    enrichBook.mockRejectedValue(new Error('request canceled'));

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    let unmount = () => {};

    try {
      ({ unmount } = render(
        <QueryClientProvider client={queryClient}>
          <PrizeDetailScreen prizeId={42} />
        </QueryClientProvider>,
      ));

      await waitFor(() => {
        expect(getById).toHaveBeenCalledTimes(2);
      });
      await new Promise(resolve => setTimeout(resolve, 50));

      expect(syncPrize).toHaveBeenCalledTimes(1);
      expect(enrichBook).toHaveBeenCalledTimes(1);
    } finally {
      unmount();
      queryClient.clear();
      warn.mockRestore();
    }
  });
});
