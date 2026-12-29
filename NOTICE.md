# Third-party notices

devaim ships what other people made. This file says where it comes from, and under which license.

## Bundled npm packages

Each packaged build of devaim includes `THIRD-PARTY-LICENSES.txt` in its resources folder. It lists every runtime npm package shipped with devaim, with its license text.

`npm run build` generates that file through `scripts/licenses/generate.ts`. `npm test` checks every runtime package in `package-lock.json` against the allowed permissive licenses.

Electron ships its own notices in `LICENSE` and `LICENSES.chromium.html`.

## The colors of the languages

`src/renderer/shared/widgets/code/language-colors.ts` has the colors of [Linguist](https://github.com/github-linguist/linguist), which GitHub uses to name the languages of a repository. Copyright (c) 2017 GitHub, Inc. Its license is [MIT](#the-mit-license).

## The themes of the code

`src/shared/code-viewer-themes/` has the colors of themes for Visual Studio Code. devaim took the colors of the text and of each kind of word, and made the tints of the lines from the green, the red, the blue and the text of the theme. The files came from [tm-themes](https://github.com/shikijs/textmate-grammars-themes), but for Tokyo Night Light, which came from its own repository.

The names of the themes stay those of their authors. No author endorses devaim.

| Themes                                     | Source                                                                                          | Copyright                                                                              | License    |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- | ---------- |
| GitHub Dark, GitHub Light                  | [primer/github-vscode-theme](https://github.com/primer/github-vscode-theme)                     | Copyright (c) 2020 Primer                                                              | MIT        |
| One Dark Pro                               | [Binaryify/OneDark-Pro](https://github.com/Binaryify/OneDark-Pro)                               | Copyright (c) 2013-2022 Binaryify                                                      | MIT        |
| One Light                                  | [akamud/vscode-theme-onelight](https://github.com/akamud/vscode-theme-onelight)                 | Copyright (c) 2015 Mahmoud Ali                                                         | MIT        |
| Dracula                                    | [dracula/visual-studio-code](https://github.com/dracula/visual-studio-code)                     | Copyright (c) 2016 Dracula Theme                                                       | MIT        |
| Nord                                       | [nordtheme/visual-studio-code](https://github.com/nordtheme/visual-studio-code)                 | Copyright (c) 2016-present Sven Greb development@svengreb.de (https://www.svengreb.de) | MIT        |
| Tokyo Night, Tokyo Night Light             | [tokyo-night/tokyo-night-vscode-theme](https://github.com/tokyo-night/tokyo-night-vscode-theme) | Copyright (c) 2018-present Enkia                                                       | MIT        |
| Catppuccin Mocha, Macchiato, Frappé, Latte | [catppuccin/vscode](https://github.com/catppuccin/vscode)                                       | Copyright (c) 2021 Catppuccin                                                          | MIT        |
| Solarized Dark, Solarized Light, Monokai   | [microsoft/vscode](https://github.com/microsoft/vscode)                                         | Copyright (c) 2015 - present Microsoft Corporation                                     | MIT        |
| Gruvbox Dark, Gruvbox Light                | [jdinhify/vscode-theme-gruvbox](https://github.com/jdinhify/vscode-theme-gruvbox)               | Copyright © 2017 JD                                                                   | MIT        |
| Rosé Pine, Rosé Pine Dawn                  | [rose-pine/vscode](https://github.com/rose-pine/vscode)                                         | Copyright (c) 2021 Rosé Pine                                                           | MIT        |
| Ayu Dark, Ayu Mirage, Ayu Light            | [ayu-theme/vscode-ayu](https://github.com/ayu-theme/vscode-ayu)                                 | Copyright (c) 2016 Ike Kurghinyan                                                      | MIT        |
| Night Owl                                  | [sdras/night-owl-vscode-theme](https://github.com/sdras/night-owl-vscode-theme)                 | Copyright (c) 2018 Sarah Drasner                                                       | MIT        |
| Kanagawa Wave                              | [metapho-re/kanagawa-vscode-theme](https://github.com/metapho-re/kanagawa-vscode-theme)         | Copyright (c) 2026 Pierre-Alain Castella                                               | MIT        |
| Everforest Dark                            | [sainnhe/everforest-vscode](https://github.com/sainnhe/everforest-vscode)                       | Copyright (c) 2020 sainnhe                                                             | MIT        |
| SynthWave '84                              | [robb0wen/synthwave-vscode](https://github.com/robb0wen/synthwave-vscode)                       | Copyright (c) 2019 Robb Owen                                                           | MIT        |
| Vitesse Dark, Vitesse Light                | [antfu/vscode-theme-vitesse](https://github.com/antfu/vscode-theme-vitesse)                     | Copyright (c) 2020 Primer; Copyright (c) 2021 Anthony Fu                               | MIT        |
| Material Oceanic, Palenight                | [antfu/vsc-material-theme](https://github.com/antfu/vsc-material-theme)                         | Copyright 2017 Mattia Astorino                                                         | Apache-2.0 |

## The MIT license

```text
Permission is hereby granted, free of charge, to any person
obtaining a copy of this software and associated documentation
files (the "Software"), to deal in the Software without
restriction, including without limitation the rights to use,
copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the
Software is furnished to do so, subject to the following
conditions:

The above copyright notice and this permission notice shall be
included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES
OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT
HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY,
WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING
FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR
OTHER DEALINGS IN THE SOFTWARE.
```

## The Apache license 2.0

```text
Apache License
                           Version 2.0, January 2004
                        http://www.apache.org/licenses/

   TERMS AND CONDITIONS FOR USE, REPRODUCTION, AND DISTRIBUTION

   1. Definitions.

      "License" shall mean the terms and conditions for use, reproduction,
      and distribution as defined by Sections 1 through 9 of this document.

      "Licensor" shall mean the copyright owner or entity authorized by
      the copyright owner that is granting the License.

      "Legal Entity" shall mean the union of the acting entity and all
      other entities that control, are controlled by, or are under common
      control with that entity. For the purposes of this definition,
      "control" means (i) the power, direct or indirect, to cause the
      direction or management of such entity, whether by contract or
      otherwise, or (ii) ownership of fifty percent (50%) or more of the
      outstanding shares, or (iii) beneficial ownership of such entity.

      "You" (or "Your") shall mean an individual or Legal Entity
      exercising permissions granted by this License.

      "Source" form shall mean the preferred form for making modifications,
      including but not limited to software source code, documentation
      source, and configuration files.

      "Object" form shall mean any form resulting from mechanical
      transformation or translation of a Source form, including but
      not limited to compiled object code, generated documentation,
      and conversions to other media types.

      "Work" shall mean the work of authorship, whether in Source or
      Object form, made available under the License, as indicated by a
      copyright notice that is included in or attached to the work
      (an example is provided in the Appendix below).

      "Derivative Works" shall mean any work, whether in Source or Object
      form, that is based on (or derived from) the Work and for which the
      editorial revisions, annotations, elaborations, or other modifications
      represent, as a whole, an original work of authorship. For the purposes
      of this License, Derivative Works shall not include works that remain
      separable from, or merely link (or bind by name) to the interfaces of,
      the Work and Derivative Works thereof.

      "Contribution" shall mean any work of authorship, including
      the original version of the Work and any modifications or additions
      to that Work or Derivative Works thereof, that is intentionally
      submitted to Licensor for inclusion in the Work by the copyright owner
      or by an individual or Legal Entity authorized to submit on behalf of
      the copyright owner. For the purposes of this definition, "submitted"
      means any form of electronic, verbal, or written communication sent
      to the Licensor or its representatives, including but not limited to
      communication on electronic mailing lists, source code control systems,
      and issue tracking systems that are managed by, or on behalf of, the
      Licensor for the purpose of discussing and improving the Work, but
      excluding communication that is conspicuously marked or otherwise
      designated in writing by the copyright owner as "Not a Contribution."

      "Contributor" shall mean Licensor and any individual or Legal Entity
      on behalf of whom a Contribution has been received by Licensor and
      subsequently incorporated within the Work.

   2. Grant of Copyright License. Subject to the terms and conditions of
      this License, each Contributor hereby grants to You a perpetual,
      worldwide, non-exclusive, no-charge, royalty-free, irrevocable
      copyright license to reproduce, prepare Derivative Works of,
      publicly display, publicly perform, sublicense, and distribute the
      Work and such Derivative Works in Source or Object form.

   3. Grant of Patent License. Subject to the terms and conditions of
      this License, each Contributor hereby grants to You a perpetual,
      worldwide, non-exclusive, no-charge, royalty-free, irrevocable
      (except as stated in this section) patent license to make, have made,
      use, offer to sell, sell, import, and otherwise transfer the Work,
      where such license applies only to those patent claims licensable
      by such Contributor that are necessarily infringed by their
      Contribution(s) alone or by combination of their Contribution(s)
      with the Work to which such Contribution(s) was submitted. If You
      institute patent litigation against any entity (including a
      cross-claim or counterclaim in a lawsuit) alleging that the Work
      or a Contribution incorporated within the Work constitutes direct
      or contributory patent infringement, then any patent licenses
      granted to You under this License for that Work shall terminate
      as of the date such litigation is filed.

   4. Redistribution. You may reproduce and distribute copies of the
      Work or Derivative Works thereof in any medium, with or without
      modifications, and in Source or Object form, provided that You
      meet the following conditions:

      (a) You must give any other recipients of the Work or
          Derivative Works a copy of this License; and

      (b) You must cause any modified files to carry prominent notices
          stating that You changed the files; and

      (c) You must retain, in the Source form of any Derivative Works
          that You distribute, all copyright, patent, trademark, and
          attribution notices from the Source form of the Work,
          excluding those notices that do not pertain to any part of
          the Derivative Works; and

      (d) If the Work includes a "NOTICE" text file as part of its
          distribution, then any Derivative Works that You distribute must
          include a readable copy of the attribution notices contained
          within such NOTICE file, excluding those notices that do not
          pertain to any part of the Derivative Works, in at least one
          of the following places: within a NOTICE text file distributed
          as part of the Derivative Works; within the Source form or
          documentation, if provided along with the Derivative Works; or,
          within a display generated by the Derivative Works, if and
          wherever such third-party notices normally appear. The contents
          of the NOTICE file are for informational purposes only and
          do not modify the License. You may add Your own attribution
          notices within Derivative Works that You distribute, alongside
          or as an addendum to the NOTICE text from the Work, provided
          that such additional attribution notices cannot be construed
          as modifying the License.

      You may add Your own copyright statement to Your modifications and
      may provide additional or different license terms and conditions
      for use, reproduction, or distribution of Your modifications, or
      for any such Derivative Works as a whole, provided Your use,
      reproduction, and distribution of the Work otherwise complies with
      the conditions stated in this License.

   5. Submission of Contributions. Unless You explicitly state otherwise,
      any Contribution intentionally submitted for inclusion in the Work
      by You to the Licensor shall be under the terms and conditions of
      this License, without any additional terms or conditions.
      Notwithstanding the above, nothing herein shall supersede or modify
      the terms of any separate license agreement you may have executed
      with Licensor regarding such Contributions.

   6. Trademarks. This License does not grant permission to use the trade
      names, trademarks, service marks, or product names of the Licensor,
      except as required for reasonable and customary use in describing the
      origin of the Work and reproducing the content of the NOTICE file.

   7. Disclaimer of Warranty. Unless required by applicable law or
      agreed to in writing, Licensor provides the Work (and each
      Contributor provides its Contributions) on an "AS IS" BASIS,
      WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or
      implied, including, without limitation, any warranties or conditions
      of TITLE, NON-INFRINGEMENT, MERCHANTABILITY, or FITNESS FOR A
      PARTICULAR PURPOSE. You are solely responsible for determining the
      appropriateness of using or redistributing the Work and assume any
      risks associated with Your exercise of permissions under this License.

   8. Limitation of Liability. In no event and under no legal theory,
      whether in tort (including negligence), contract, or otherwise,
      unless required by applicable law (such as deliberate and grossly
      negligent acts) or agreed to in writing, shall any Contributor be
      liable to You for damages, including any direct, indirect, special,
      incidental, or consequential damages of any character arising as a
      result of this License or out of the use or inability to use the
      Work (including but not limited to damages for loss of goodwill,
      work stoppage, computer failure or malfunction, or any and all
      other commercial damages or losses), even if such Contributor
      has been advised of the possibility of such damages.

   9. Accepting Warranty or Additional Liability. While redistributing
      the Work or Derivative Works thereof, You may choose to offer,
      and charge a fee for, acceptance of support, warranty, indemnity,
      or other liability obligations and/or rights consistent with this
      License. However, in accepting such obligations, You may act only
      on Your own behalf and on Your sole responsibility, not on behalf
      of any other Contributor, and only if You agree to indemnify,
      defend, and hold each Contributor harmless for any liability
      incurred by, or claims asserted against, such Contributor by reason
      of your accepting any such warranty or additional liability.

   END OF TERMS AND CONDITIONS

   APPENDIX: How to apply the Apache License to your work.

      To apply the Apache License to your work, attach the following
      boilerplate notice, with the fields enclosed by brackets "{}"
      replaced with your own identifying information. (Don't include
      the brackets!)  The text should be enclosed in the appropriate
      comment syntax for the file format. We also recommend that a
      file or class name and description of purpose be included on the
      same "printed page" as the copyright notice for easier
      identification within third-party archives.

   Copyright 2017 Mattia Astorino

   Licensed under the Apache License, Version 2.0 (the "License");
   you may not use this file except in compliance with the License.
   You may obtain a copy of the License at

       http://www.apache.org/licenses/LICENSE-2.0

   Unless required by applicable law or agreed to in writing, software
   distributed under the License is distributed on an "AS IS" BASIS,
   WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
   See the License for the specific language governing permissions and
   limitations under the License.
```
