import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { isNative } from './platform';

export type ShareOutcome = 'shared' | 'saved' | 'cancelled' | 'failed';

/**
 * Shares a picture (spec 10 item 7). On the phone: the PNG goes to the app's cache folder and the
 * Android share sheet opens. On the web: the Web Share API with the file, or a download.
 */
export async function shareImage(
  canvas: HTMLCanvasElement,
  fileName: string,
  text: string,
): Promise<ShareOutcome> {
  try {
    if (isNative()) {
      const data = canvas.toDataURL('image/png').split(',')[1] ?? '';
      const file = await Filesystem.writeFile({ path: fileName, data, directory: Directory.Cache });
      await Share.share({ title: 'Echo', text, files: [file.uri], dialogTitle: 'Share' });
      return 'shared';
    }
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) return 'failed';
    const file = new File([blob], fileName, { type: 'image/png' });
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], text, title: 'Echo' });
      return 'shared';
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    return 'saved';
  } catch (e) {
    // Closing the share sheet rejects with "Share canceled" (native) or AbortError (web).
    const msg = e instanceof Error ? `${e.name} ${e.message}` : String(e);
    return /cancel|abort/i.test(msg) ? 'cancelled' : 'failed';
  }
}
