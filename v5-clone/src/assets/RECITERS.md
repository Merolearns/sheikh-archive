# Entry recitation recordings: Ta Ha 20:114

The site plays one verse, Ta Ha 20:114, when a visitor enters. Five
recordings rotate visit to visit, in this order: Mohamed Siddiq
El-Minshawi, Abdul Basit Abdus-Samad, Mahmoud Khalil Al-Husary,
Mustafa Ismail, Hassan Saleh. All five are murattal recitations of
the complete ayah, verified by transcription (faster-whisper,
Arabic): each file contains the full ayah and nothing else. The
first four were verified on 2026-12-01; Hassan Saleh on 2026-12-02.

The first four retrieved 2026-12-01; Hassan Saleh retrieved
2026-12-02. Loudness matched with two-pass ffmpeg loudnorm
(I=-16 LUFS, TP=-1.5 dB, LRA=11, linear) and re-encoded; durations
below are the shipped files.

## recitation-minshawi.mp3

- Reciter: Mohamed Siddiq El-Minshawi (murattal)
- Source: https://everyayah.com/data/Minshawy_Murattal_128kbps/020114.mp3
- Cross-check: decoded audio identical to
  https://cdn.islamic.network/quran/audio/128/ar.minshawi/2462.mp3
- Shipped: 304036 bytes, 18.94 s, 128 kbps
- SHA-256: 528850082b1d61bc088dc44fc65d6d9dc6048e94b10e22cfb42d694b5186c003

## recitation-abdulbasit.mp3

- Reciter: Abdul Basit Abdus-Samad (murattal)
- Source: https://everyayah.com/data/Abdul_Basit_Murattal_192kbps/020114.mp3
- Cross-check: decoded audio identical to
  https://cdn.islamic.network/quran/audio/192/ar.abdulbasitmurattal/2462.mp3
- Shipped: 531196 bytes, 22.07 s, 192 kbps
- SHA-256: 80aedff3a3a603b78aa8e3afdcd5cb30ce972580b7605ff8d49b7c97165c3a72

## recitation-husary.mp3

- Reciter: Mahmoud Khalil Al-Husary (murattal)
- Source: https://everyayah.com/data/Husary_128kbps/020114.mp3
- Cross-check: decoded audio identical to
  https://cdn.islamic.network/quran/audio/128/ar.husary/2462.mp3
- Shipped: 479574 bytes, 29.91 s, 128 kbps
- SHA-256: 6e64627fdee182d7baa201448a18486e73c1e893715fab785ef722dfcec4f33f

## recitation-mustafa.mp3

- Reciter: Mustafa Ismail (murattal)
- Source: https://cdn.mp3quran.net/audio/mustafa-ismail/r1/020.mp3
  (full surah 20, mp3quran.net reciter 125, murattal moshaf)
- Derivation: ayah 114 segment cut at 1244.7 s to 1261.25 s of the
  surah file. Boundaries from whisper word alignment (ayah 114 words
  at 1244.86 s to 1260.64 s) refined with ffmpeg silencedetect pause
  midpoints (pauses 1244.01-1245.27 s and 1260.71-1261.82 s), then
  loudness-matched and re-encoded as above.
- Shipped: 266013 bytes, 16.55 s, 128 kbps
- SHA-256: 4bc88d5154260984a583262cf412e7d12bc31b97ae56791e8883bc5b5046a9e9

## recitation-hassansaleh.mp3

- Reciter: Hassan Saleh (murattal)
- Source: https://cdn.mp3quran.net/audio/hassan-saleh/r1/020.mp3
  (full surah 20, mp3quran.net reciter 286, murattal moshaf 299)
- Derivation: ayah 114 segment cut at 970.80 s to 990.62 s of the
  surah file. Boundaries from the mp3quran ayat_timing for read 299
  (ayah 114 at 966.88 s to 990.02 s) refined with whisper word
  alignment (ayah 114 words at 970.54 s to 990.52 s) and a waveform
  energy profile (pause midpoints 970.80 s and 990.62 s), then
  loudness-matched and re-encoded as above. Retrieved 2026-12-02.
- Shipped: 318327 bytes, 19.82 s, 128 kbps
- SHA-256: 4cf86c8156528b5d5bc5bf7c17edbe4e5cf5fb696174c87ba31c855335ce59b0

## Licensing note

These recordings are distributed by their source sites for listening
and sharing; no public-domain or CC0 claim is made for them. The
previous entry recording (Aaqib Azeez via Wikimedia Commons, CC0)
was replaced by the owner's decision on 2026-12-01.
