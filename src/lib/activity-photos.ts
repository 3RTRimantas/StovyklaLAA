import { uuid } from 'expo';
import { File } from 'expo-file-system';
import type { ImagePickerAsset } from 'expo-image-picker';
import { Platform } from 'react-native';

import { supabase } from './supabase';

const bucket = 'activity-photos';
const prefix = 'storage:';
const maxBytes = 5 * 1024 * 1024;
const imageExtensions: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/heic': 'heic',
  'image/heif': 'heif',
};

export async function uploadActivityPhoto(campId: string, asset: ImagePickerAsset): Promise<string> {
  const mimeType = asset.mimeType ?? asset.file?.type ?? '';
  const extension = imageExtensions[mimeType];
  if (!extension) throw new Error('Pasirinkite JPEG, PNG, WebP arba HEIF nuotrauką.');
  if ((asset.fileSize ?? asset.file?.size ?? 0) > maxBytes) {
    throw new Error('Nuotrauka gali būti iki 5 MB.');
  }
  const bytes = asset.file
    ? await asset.file.arrayBuffer()
    : await (Platform.OS === 'web' ? (await fetch(asset.uri)).arrayBuffer() : new File(asset.uri).arrayBuffer());
  if (!bytes.byteLength || bytes.byteLength > maxBytes) {
    throw new Error('Pasirinkite nenulinio dydžio nuotrauką iki 5 MB.');
  }
  const path = `${campId}/${uuid.v4()}.${extension}`;
  const { error } = await supabase.storage.from(bucket).upload(path, bytes, { contentType: mimeType });
  if (error) throw new Error('Nepavyko įkelti nuotraukos. Bandykite dar kartą.');
  return prefix + path;
}

export async function resolveActivityPhotos(values: (string | null)[]) {
  const photos = new Map<string, string>();
  const paths = new Set<string>();
  for (const value of values) {
    if (value?.startsWith(prefix)) paths.add(value.slice(prefix.length));
    else if (value?.startsWith('https://') || value?.startsWith('http://')) photos.set(value, value);
  }
  if (paths.size) {
    const { data } = await supabase.storage.from(bucket).createSignedUrls([...paths], 900);
    for (const item of data ?? []) {
      if (item.path && item.signedUrl) photos.set(prefix + item.path, item.signedUrl);
    }
  }
  return photos;
}
