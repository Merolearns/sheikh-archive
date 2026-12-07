# Entry recitation recordings: Ta Ha 20:114

The site plays one verse, Ta Ha 20:114, when a visitor enters. Five
recordings rotate visit to visit, in this order: Mohamed Siddiq
El-Minshawi, Abdul Basit Abdus-Samad, Mahmoud Khalil Al-Husary,
Mustafa Ismail, Hassan Saleh. All five are murattal recitations of
the complete ayah, verified by transcription (faster-whisper,
Arabic): each file contains the full ayah and nothing else. The
first four were verified on 2026-12-01. The Hassan Saleh file
shipped 2026-12-02 was cut from the wrong word start and omitted
the first four words; it was re-cut and re-verified on 2026-12-06
(review defect C1-1). A fluent-listener check of the long
melisma on one word in that recording is still owed.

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
- Derivation: ayah 114 segment cut at 967.15 s to 990.62 s of the
  surah file (re-cut 2026-12-06). The 2026-12-02 cut started at
  970.80 s, the start of the fifth word, and dropped the opening
  four words. The new start sits in the pause before the ayah
  (waveform energy minimum at 967.20-967.25 s, speech onset
  967.30 s); the end is unchanged. Verified by transcription
  (faster-whisper small, Arabic, word timestamps): first word is
  the ayah opening, no word of ayah 113 at the head, no word of
  ayah 115 at the tail. One word carries an 8.2 s melisma
  (9.36-17.52 s in the shipped file); the energy profile shows
  continuous vocalization through that span. Loudness-matched
  (two-pass loudnorm, measured input -11.04 LUFS) and re-encoded.
  Retrieved 2026-12-02.
- Shipped: 376841 bytes, 23.47 s, 128 kbps
- SHA-256: 893968fafd1cb817db87278f94961d547a0da994e7c94a6bc6b0bc0c8cb59505

## Licensing note

These recordings are distributed by their source sites for listening
and sharing; no public-domain or CC0 claim is made for them. The
previous entry recording (Aaqib Azeez via Wikimedia Commons, CC0)
was replaced by the owner's decision on 2026-12-01.
