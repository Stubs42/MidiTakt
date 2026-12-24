# Credits

## The chord table of Progress

The Progress module chooses chords with a table of how often one chord follows another (`src/modules/progress/corpus.json`). The table holds only counts, no songs. It was counted from two collections of chord sequences:

- **ChoCo, the Chord Corpus** v1.0.0 — de Berardinis, Poltronieri et al., *Scientific Data* 10, 2023, doi:10.1038/s41597-023-02410-w. Only its parts under the Creative Commons Attribution 4.0 licence (CC BY 4.0) were used: 14,872 songs.
- **Chordonomicon** v2 — Kantarelis, Thomas, Lyberatos, Dervakos, Stamou, 2024, arXiv:2410.22046. Licensed under Creative Commons Attribution-NonCommercial 4.0 (CC BY-NC 4.0): 675,792 songs. Its songs have no keys; the keys were estimated.

Because part of it comes from Chordonomicon, **the chord table may not be used for commercial purposes**, whatever else you do with MidiTakt. The scripts that build the table from the downloaded collections are in `scripts/corpus/`.

## INTEGRA-7

INTEGRA-7 is a product of Roland Corporation. The Integra module lists the tone names and numbers of the INTEGRA-7 (`src/modules/integra/catalog.json`) so that you can find and call up a tone by name. MidiTakt is not affiliated with, endorsed by or connected to Roland Corporation.
