import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { promisify } from 'node:util';
import path from 'node:path';
import type { EpisodeSubtitleLine } from '../../../../packages/contracts/src/episodes.js';

const execFileAsync = promisify(execFile);

function resolveMediaBin(bin: 'ffmpeg' | 'ffprobe'): string {
  const localAppData = process.env.LOCALAPPDATA;
  if (localAppData) {
    const wingetLink = path.join(localAppData, 'Microsoft', 'WinGet', 'Links', bin + '.exe');
    if (existsSync(wingetLink)) return wingetLink;
  }
  return bin;
}

export async function probeMediaDuration(filePath: string): Promise<number | null> {
  if (!existsSync(filePath)) return null;
  try {
    const { stdout } = await execFileAsync(
      resolveMediaBin('ffprobe'),
      ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', filePath],
      { timeout: 15_000, windowsHide: true },
    );
    const sec = Number.parseFloat(stdout.trim());
    return Number.isFinite(sec) && sec > 0 ? Math.round(sec * 100) / 100 : null;
  } catch {
    return null;
  }
}

function assTime(sec: number): string {
  const safe = Math.max(0, sec);
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = Math.floor(safe % 60);
  const cs = Math.floor((safe - Math.floor(safe)) * 100);
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

function escapeAssText(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/\{/g, '\\{').replace(/\}/g, '\\}').replace(/\r?\n/g, '\\N');
}

/**
 * Generates minimalist CAICAI-style centered white subtitles with thin black outline
 * (plus slightly softer italic/tinted parenthetical subtitles for inner-voice translations).
 */
export function buildCaicaiAss(subtitles: EpisodeSubtitleLine[], playResX = 720, playResY = 1280): string {
  const header = [
    '[Script Info]',
    'ScriptType: v4.00+',
    `PlayResX: ${playResX}`,
    `PlayResY: ${playResY}`,
    'ScaledBorderAndShadow: yes',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    'Style: Normal,Microsoft YaHei,34,&H00FFFFFF,&H000000FF,&H00141414,&H64000000,0,0,0,0,100,100,0,0,1,2.2,0.8,2,36,36,340,1',
    'Style: Paren,Microsoft YaHei,31,&H00D8F3FF,&H000000FF,&H00181818,&H64000000,0,0,0,0,100,100,0,0,1,2.0,0.8,2,36,36,340,1',
    'Style: Sfx,Microsoft YaHei,36,&H00FFE680,&H000000FF,&H00141414,&H64000000,1,0,0,0,100,100,0,0,1,2.5,0.8,2,36,36,340,1',
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ];
  const lines = subtitles
    .filter((line) => line.text.trim().length > 0 && line.endSec > line.startSec)
    .sort((a, b) => a.startSec - b.startSec)
    .map((line) => {
      const style = line.style === 'paren' ? 'Paren' : line.style === 'sfx' ? 'Sfx' : 'Normal';
      return `Dialogue: 0,${assTime(line.startSec)},${assTime(line.endSec)},${style},,0,0,0,,${escapeAssText(line.text.trim())}`;
    });
  return [...header, ...lines, ''].join('\n');
}

function escapeFfmpegFilterPath(filePath: string): string {
  return filePath.replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "\\'");
}

async function runFfmpeg(args: string[]) {
  try {
    await execFileAsync(resolveMediaBin('ffmpeg'), ['-y', ...args], { timeout: 180_000, windowsHide: true });
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    if (/ENOENT/i.test(msg)) throw new Error('FFMPEG_NOT_INSTALLED');
    throw new Error('FFMPEG_COMPOSE_FAILED:' + msg.slice(0, 240));
  }
}

export async function concatVideos(inputPaths: string[], outputPath: string): Promise<{ filePath: string; durationSec: number | null }> {
  if (!inputPaths.length) throw new Error('COMPOSE_NO_INPUT_VIDEOS');
  for (const file of inputPaths) {
    if (!existsSync(file)) throw new Error('COMPOSE_INPUT_MISSING:' + path.basename(file));
  }
  mkdirSync(path.dirname(outputPath), { recursive: true });

  if (inputPaths.length === 1) {
    await runFfmpeg(['-i', inputPaths[0]!, '-c', 'copy', '-movflags', '+faststart', outputPath]);
  } else {
    const listFile = outputPath + '.concat.txt';
    const content = inputPaths.map((p) => `file '${p.replace(/\\/g, '/').replace(/'/g, "'\\''")}'`).join('\n');
    writeFileSync(listFile, content, 'utf8');
    try {
      await runFfmpeg(['-f', 'concat', '-safe', '0', '-i', listFile, '-c:v', 'libx264', '-preset', 'fast', '-crf', '20', '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', outputPath]);
    } finally {
      if (existsSync(listFile)) unlinkSync(listFile);
    }
  }
  const durationSec = await probeMediaDuration(outputPath);
  return { filePath: outputPath, durationSec };
}

export async function burnSubtitles(
  inputVideoPath: string,
  subtitles: EpisodeSubtitleLine[],
  outputPath: string,
): Promise<{ filePath: string; durationSec: number | null }> {
  if (!existsSync(inputVideoPath)) throw new Error('COMPOSE_INPUT_MISSING');
  mkdirSync(path.dirname(outputPath), { recursive: true });
  const assPath = outputPath + '.ass';
  writeFileSync(assPath, buildCaicaiAss(subtitles), 'utf8');
  try {
    const escaped = escapeFfmpegFilterPath(assPath);
    await runFfmpeg([
      '-i',
      inputVideoPath,
      '-vf',
      `ass='${escaped}'`,
      '-c:v',
      'libx264',
      '-preset',
      'fast',
      '-crf',
      '20',
      '-c:a',
      'copy',
      '-movflags',
      '+faststart',
      outputPath,
    ]);
  } finally {
    if (existsSync(assPath)) unlinkSync(assPath);
  }
  const durationSec = await probeMediaDuration(outputPath);
  return { filePath: outputPath, durationSec };
}
