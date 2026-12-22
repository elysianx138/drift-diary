export type WatercolorAssetKey =
  | 'xuanPaper'
  | 'cottageLv1'
  | 'cottageLv2'
  | 'teaPavilion'
  | 'peachTree'
  | 'stoneBridge';

export interface WatercolorAssets {
  images: Partial<Record<WatercolorAssetKey, HTMLImageElement>>;
  ready: boolean;
}

const ASSET_PATHS: Record<WatercolorAssetKey, string> = {
  xuanPaper: './assets/xuan_paper.jpg',
  cottageLv1: './assets/cottage_lv1.png',
  cottageLv2: './assets/cottage_lv2.png',
  teaPavilion: './assets/tea_pavilion.png',
  peachTree: './assets/peach_tree.png',
  stoneBridge: './assets/stone_bridge.png',
};

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

export async function loadWatercolorAssets(): Promise<WatercolorAssets> {
  const entries = await Promise.all(
    (Object.keys(ASSET_PATHS) as WatercolorAssetKey[]).map(async (key) => {
      const img = await loadImage(ASSET_PATHS[key]);
      return [key, img] as const;
    }),
  );

  const images: Partial<Record<WatercolorAssetKey, HTMLImageElement>> = {};
  let loadedCount = 0;
  for (const [key, img] of entries) {
    if (img) {
      images[key] = img;
      loadedCount += 1;
    }
  }

  return {
    images,
    ready: loadedCount > 0,
  };
}
