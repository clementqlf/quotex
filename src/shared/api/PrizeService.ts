import { supabase } from './supabase';
import { LiteraryPrize } from './types';

export interface SyncPrizeResult {
  success: boolean;
  prizeId?: number;
  prizeName?: string;
  laureatesCount?: number;
  hasMore?: boolean;
  skipped?: boolean;
  reason?: 'sync_in_progress' | 'recently_synced' | 'retry_cooldown';
}

export const PrizeService = {
  async getAll(): Promise<LiteraryPrize[]> {
    const { data, error } = await supabase
      .from('LiteraryPrize')
      .select(`
        id, name, description, image, inventaireUri, wikipediaTitle, inceptionYear, founder,
        laureates:Laureate (
          *,
          author:Author (*),
          book:Book (*)
        )
      `)
      .order('name');

    if (error) throw error;
    return (data as any) || [];
  },

  async getById(id: number): Promise<LiteraryPrize | null> {
    const { data, error } = await supabase
      .from('LiteraryPrize')
      .select(`
        id, name, description, image, inventaireUri, wikipediaTitle, inceptionYear, founder,
        laureates:Laureate (
          *,
          author:Author (*),
          book:Book (*)
        )
      `)
      .eq('id', id)
      .single();

    if (error) throw error;
    return data as any;
  },

  async syncPrize(params: { prizeName?: string; prizeUri?: string; offset?: number; limit?: number }): Promise<SyncPrizeResult> {
    const { data, error } = await supabase.functions.invoke<SyncPrizeResult>('sync-prizes', {
      body: params,
    });

    if (error) throw error;
    if (!data) throw new Error('Prize sync returned no data');
    return data;
  }
};
