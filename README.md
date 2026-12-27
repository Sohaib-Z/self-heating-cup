# Self-heating cup

A disposable 12 oz cup that heats its own drink. You pull a tab at the base, water drops out of the wall onto quicklime, and the steam heats the drink. No plug, no flame, and no aluminium.

This repository holds the launch page and the CAD files.

![The page after the tab is pulled](preview.png)

## See the page

Download the folder and open `index.html` in any modern browser. There is nothing to install or build.

To put it online with GitHub Pages: **Settings > Pages > Deploy from a branch > main > / (root)**. On a free GitHub account the repository has to be public for this.

## How the cup works

1. **Peel.** Lift the lid, peel off the film, click the lid back on.
2. **Pull.** Pull the tab at the base all the way. Eight ports open and 55 mL of water drops onto 100 g of quicklime.
3. **Puff.** Steam rises around the drink's steel wall and heats it. A puff from the back of the lid means it is ready.
4. **Sip.** Swirl it first, because the top gets hottest.

![Cutaway of the cup](design/cutaway.png)

![Parts and materials](design/parts-and-materials.png)

## What is in here

| Path | What it is |
| --- | --- |
| `index.html` | The words and structure of the page |
| `style.css` | Colours, type and layout |
| `page.js` | The pull, the heat effect, scrolling and controls |
| `cup.js` | Draws the 3D cup |
| `cup-model.js` | The cup's shape, made from the CAD file |
| `design/self-heating-cup-assembly.step` | The full CAD assembly, opens in SolidWorks and most CAD programs |
| `design/self-heating-cup-solidworks-builder.swb` | A SolidWorks macro that builds editable parts (not yet run in SolidWorks itself) |
| `tools/export_model.py` | Remakes `cup-model.js` after the CAD file changes |

## Common changes

- **Add a sign-up button:** paste your form's address into `SIGNUP` at the top of `page.js`. "Join the list" buttons then appear.
- **Change the name:** the brand name "Pull" is only in `index.html`.
- **Change the heating numbers:** edit `CURVE` near the top of `page.js`.

## Status and safety

This is a concept design. Nothing has been built, measured or approved yet, and the times and temperatures are estimates.

Quicklime is caustic and gets very hot with water. Do not build or test one until a qualified engineer has reviewed the design. These need testing first:

- pulling the tab with no drink inside, which could get hot enough to soften the plastic
- how much room the lime needs as it swells
- hot, caustic water leaking from the steam slots if the cup tips over while heating

## Credits

[three.js](https://threejs.org) (MIT), and the typefaces [Anybody](https://github.com/Etcetera-Type-Co/Anybody) and [Instrument Sans](https://github.com/Instrument/instrument-sans) (SIL Open Font License). Their licences are next to the files.
