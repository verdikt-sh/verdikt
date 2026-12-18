# Changelog

## [0.8.1](https://github.com/verdikt-sh/verdikt/compare/v0.8.0...v0.8.1) (2026-12-17)


### Bug Fixes

* **deps:** bump transitive semver to patched versions ([#353](https://github.com/verdikt-sh/verdikt/issues/353)) ([4ad1dee](https://github.com/verdikt-sh/verdikt/commit/4ad1dee9e4e43bac613d7cf6a228bd29b05731ef))

## [0.8.0](https://github.com/verdikt-sh/verdikt/compare/v0.7.0...v0.8.0) (2026-12-15)


### Features

* **desktop:** check for updates from the app menu and Settings › About ([#333](https://github.com/verdikt-sh/verdikt/issues/333)) ([1909ac1](https://github.com/verdikt-sh/verdikt/commit/1909ac10ff64840fb5cd597c8ba1366224458a07))
* **desktop:** the macOS app is notarized and updates itself per release channel ([#316](https://github.com/verdikt-sh/verdikt/issues/316)) ([ea9e999](https://github.com/verdikt-sh/verdikt/commit/ea9e99981f23a6b8efe246600545ee9c3bee7045))
* **document:** every task folder file is a document, kept by the server as its settings allow ([#290](https://github.com/verdikt-sh/verdikt/issues/290)) ([d910012](https://github.com/verdikt-sh/verdikt/commit/d9100120d6d6b1194c1c0692a7aaf34f10ba7bd0))
* **document:** sort the initial prompt by its age like the other documents ([#295](https://github.com/verdikt-sh/verdikt/issues/295)) ([e17adb0](https://github.com/verdikt-sh/verdikt/commit/e17adb03d9980f9c608a68f5dfa39aa966aa01b0))
* **flow:** read project flows and skills from the base ref ([#281](https://github.com/verdikt-sh/verdikt/issues/281)) ([2a07977](https://github.com/verdikt-sh/verdikt/commit/2a079776765d8b89721410878f28b272a21d623c))
* **friction:** let agents report frictions to the organisation's server ([#152](https://github.com/verdikt-sh/verdikt/issues/152)) ([35d230f](https://github.com/verdikt-sh/verdikt/commit/35d230fe0f80714a8b67c8aae5e9ada611a484a6))
* **insights:** show an organisation's usage, load and storage, and bound what its server keeps ([#304](https://github.com/verdikt-sh/verdikt/issues/304)) ([39c48c2](https://github.com/verdikt-sh/verdikt/commit/39c48c21ab0089820a945baefe077bdcefb95630))
* **load:** record the load of each task, repo and Verdikt itself, and send it to the server ([#250](https://github.com/verdikt-sh/verdikt/issues/250)) ([4abf340](https://github.com/verdikt-sh/verdikt/commit/4abf340c6c1d7499dbf8171c6d06a51fe640a3df))
* **logging:** name each entry's severity for Cloud Logging ([#315](https://github.com/verdikt-sh/verdikt/issues/315)) ([d352f7b](https://github.com/verdikt-sh/verdikt/commit/d352f7b5236633939b8dacc50b03eb67b4e51d91))
* **organisation:** be connected to several organisations at once ([#153](https://github.com/verdikt-sh/verdikt/issues/153)) ([438213a](https://github.com/verdikt-sh/verdikt/commit/438213abd4346b2006662bd16d4dbfdb6bb4ead4))
* **reader:** open the table of contents only while the pointer is at the reader's left edge ([#141](https://github.com/verdikt-sh/verdikt/issues/141)) ([52a5fd2](https://github.com/verdikt-sh/verdikt/commit/52a5fd224995d7a9e759372be1c208e1e3d48b7c))
* **release:** publish betas that Verdikt Beta hears of ([#251](https://github.com/verdikt-sh/verdikt/issues/251)) ([fc0e21c](https://github.com/verdikt-sh/verdikt/commit/fc0e21c694d13513f4cf3ad37ace53dffc180b6a))
* **report:** report a problem from Verdikt, with cleaned diagnostics ([#310](https://github.com/verdikt-sh/verdikt/issues/310)) ([4ef3721](https://github.com/verdikt-sh/verdikt/commit/4ef372136e082109fd6b7478fd6574d87fc0c876))
* **roadmap:** publish a public radar roadmap read from roadmap.json ([#276](https://github.com/verdikt-sh/verdikt/issues/276)) ([c6d089a](https://github.com/verdikt-sh/verdikt/commit/c6d089a965af0d6418cdfddd9ab36b41939da7ef))
* **server:** a failed sign-in says what went wrong without telling who has an account ([#252](https://github.com/verdikt-sh/verdikt/issues/252)) ([8049496](https://github.com/verdikt-sh/verdikt/commit/8049496284e696c134df9058bf2e61a50f998888))
* **server:** copy every blob from one blob store to another with a command ([#319](https://github.com/verdikt-sh/verdikt/issues/319)) ([f75a275](https://github.com/verdikt-sh/verdikt/commit/f75a27553516770d0432b58b3f0cbaa68db427d3))
* **server:** the server keeps its blobs on disk or in Google Cloud Storage ([#308](https://github.com/verdikt-sh/verdikt/issues/308)) ([79d2245](https://github.com/verdikt-sh/verdikt/commit/79d22451896986517335aa08c998871d6752a13a))
* **settings:** set up a new organization from the app with the first admin link ([#244](https://github.com/verdikt-sh/verdikt/issues/244)) ([16e09da](https://github.com/verdikt-sh/verdikt/commit/16e09dacd314b954c2fcfb5cedb196ccb7f41169))
* **skill-use:** record each skill use on the device and send shared ones to the org server ([#154](https://github.com/verdikt-sh/verdikt/issues/154)) ([e78a2c1](https://github.com/verdikt-sh/verdikt/commit/e78a2c1ecbf107ddfa692183ae530582f559fc41))
* **task:** a task is on or off, and one left on turns off when Verdikt starts ([#306](https://github.com/verdikt-sh/verdikt/issues/306)) ([99f7297](https://github.com/verdikt-sh/verdikt/commit/99f7297b9383969ccc58bbcd5d3842692569f924))
* **task:** turn a picked-up task on and off with a state kept on this device ([#155](https://github.com/verdikt-sh/verdikt/issues/155)) ([eeaa21d](https://github.com/verdikt-sh/verdikt/commit/eeaa21d0e3753a06ecbe3271a5bd5aab9a11a55d))
* **web:** bars that meet across a split share one header-row height ([#280](https://github.com/verdikt-sh/verdikt/issues/280)) ([c4185bd](https://github.com/verdikt-sh/verdikt/commit/c4185bdd53d2a370d5397c14ca557637c99e23ad))
* **web:** colour the added and removed lines of a file tree ([#294](https://github.com/verdikt-sh/verdikt/issues/294)) ([006e80b](https://github.com/verdikt-sh/verdikt/commit/006e80b70aa400373ca7d33ed60a71174d24c04d))
* **web:** drag the right panel as wide as the session allows, and past it to full page ([#297](https://github.com/verdikt-sh/verdikt/issues/297)) ([011434e](https://github.com/verdikt-sh/verdikt/commit/011434e264dd50a053c4ec5347afc37a9b644de9))
* **web:** open, reopen and go to a tab from the keyboard ([#296](https://github.com/verdikt-sh/verdikt/issues/296)) ([38decfe](https://github.com/verdikt-sh/verdikt/commit/38decfe323e38c1f324ab19cfe331e77506f606d))


### Bug Fixes

* **ci:** a beta hands release.yml its secrets, so it is signed and notarized ([#322](https://github.com/verdikt-sh/verdikt/issues/322)) ([bf20e39](https://github.com/verdikt-sh/verdikt/commit/bf20e39984485eb487588c55dd1e6fb20c264743))
* **ci:** merge the update feeds from inside the checkout ([#327](https://github.com/verdikt-sh/verdikt/issues/327)) ([37f3c30](https://github.com/verdikt-sh/verdikt/commit/37f3c30d1ab7c48647043bc3c6d30f121e6c842e))
* **desktop:** a Squirrel error no longer crashes the logger ([#331](https://github.com/verdikt-sh/verdikt/issues/331)) ([cb663ee](https://github.com/verdikt-sh/verdikt/commit/cb663eef9052f7c549cc669931f1742ab3369107))
* **desktop:** an app outside the Applications folder offers to move instead of updating ([#332](https://github.com/verdikt-sh/verdikt/issues/332)) ([fe64cb4](https://github.com/verdikt-sh/verdikt/commit/fe64cb4f8197f17a3fa3fad58ef2101ecb58228c))
* **desktop:** let the click that activates the window reach the page ([#307](https://github.com/verdikt-sh/verdikt/issues/307)) ([d812c3d](https://github.com/verdikt-sh/verdikt/commit/d812c3d3276b5e11c1a2b76ec95ea26f9245d2e6))
* **load:** resume an upload inside an hour, and keep the load history behind repositories ([#277](https://github.com/verdikt-sh/verdikt/issues/277)) ([fbf21f8](https://github.com/verdikt-sh/verdikt/commit/fbf21f8fcef6b8d77d6abbb0225465c871b8c783))
* **load:** the flow fixtures of the load annotation spec carry the args and prompt of a step ([#272](https://github.com/verdikt-sh/verdikt/issues/272)) ([50a9c29](https://github.com/verdikt-sh/verdikt/commit/50a9c297e69cc4e16d5513f46ce9ad1fbbc171e3))
* **reader:** keep an HTML page alive behind another tab ([#292](https://github.com/verdikt-sh/verdikt/issues/292)) ([f36687a](https://github.com/verdikt-sh/verdikt/commit/f36687a062b8f3a170a7eab78685d37857147522))
* **release:** the unsigned macOS build gets no empty signing variables ([#320](https://github.com/verdikt-sh/verdikt/issues/320)) ([d975a6c](https://github.com/verdikt-sh/verdikt/commit/d975a6ca79c279524c3b21c9595c03521b7b2a9b))
* **server:** behind a proxy, only the proxy reaches the port, and an empty TRUSTED_PROXIES warns ([#314](https://github.com/verdikt-sh/verdikt/issues/314)) ([c922045](https://github.com/verdikt-sh/verdikt/commit/c922045d65b942121e6bc7f19371a78325e26737))
* **session:** the short title ignores the language set for Claude Code ([#309](https://github.com/verdikt-sh/verdikt/issues/309)) ([1947b69](https://github.com/verdikt-sh/verdikt/commit/1947b69c3a4711a66c925d9e6440db7c57199986))
* **session:** title the session of each flow step by its skill ([#278](https://github.com/verdikt-sh/verdikt/issues/278)) ([8140322](https://github.com/verdikt-sh/verdikt/commit/81403228a0fea7e72900b17c5d257e161b92ee7f))
* **terminal:** keep a click that opens a link from the program ([#293](https://github.com/verdikt-sh/verdikt/issues/293)) ([7fcc738](https://github.com/verdikt-sh/verdikt/commit/7fcc738f7f3926bd681787d41e2988e7aee3f46f))
* **terminal:** keep every session running after a reload on any screen ([#305](https://github.com/verdikt-sh/verdikt/issues/305)) ([c147447](https://github.com/verdikt-sh/verdikt/commit/c1474474a260a218727a2185840a554201adf019))
* **test:** run the friction repository spec with the integration tests ([#291](https://github.com/verdikt-sh/verdikt/issues/291)) ([9f29979](https://github.com/verdikt-sh/verdikt/commit/9f29979bef296b26929e798606ff35ec6bfd9f0a))

## [0.7.0](https://github.com/verdikt-sh/verdikt/compare/v0.6.0...v0.7.0) (2026-12-08)


### Features

* **flow:** a step may carry its own args, with $ARGUMENTS for the flow's text ([#254](https://github.com/verdikt-sh/verdikt/issues/254)) ([5367905](https://github.com/verdikt-sh/verdikt/commit/536790527c7a730eb23e3cbee04c40f18bd539c1))

## [0.6.0](https://github.com/verdikt-sh/verdikt/compare/v0.5.0...v0.6.0) (2026-12-07)


### Features

* **flow:** each step of a flow starts a new session with a fresh conversation ([#246](https://github.com/verdikt-sh/verdikt/issues/246)) ([3d2a640](https://github.com/verdikt-sh/verdikt/commit/3d2a6408ff0d7ef4e4588ae8bfa3999756fb0082))


### Bug Fixes

* **comments:** the Comments menu preview wraps a long word and stays clamped ([#236](https://github.com/verdikt-sh/verdikt/issues/236)) ([9c96207](https://github.com/verdikt-sh/verdikt/commit/9c96207e9ac122b3d813d7bcf53f9d4850179277))
* **config:** a blank organisation plugin repository means none ([#242](https://github.com/verdikt-sh/verdikt/issues/242)) ([25b8cbd](https://github.com/verdikt-sh/verdikt/commit/25b8cbd1cc59ca0bc2438942d1b00c2d097b91e0))
* **document:** a task turned off finds the files of its worktree ([#245](https://github.com/verdikt-sh/verdikt/issues/245)) ([68f3420](https://github.com/verdikt-sh/verdikt/commit/68f342023961b1a3a08b0d28cd1e91640f7c7c8f))
* **flow:** a step with no skill is a file problem at its line ([#237](https://github.com/verdikt-sh/verdikt/issues/237)) ([8c8eef9](https://github.com/verdikt-sh/verdikt/commit/8c8eef94f3cabd3326011ab31c654fc1f5dd754f))
* **flow:** a step with no skill names its flow file like every other file problem ([#249](https://github.com/verdikt-sh/verdikt/issues/249)) ([0fe24f6](https://github.com/verdikt-sh/verdikt/commit/0fe24f6a4b2cb20a9ba91ba1d88cc688648a098a))
* **flow:** the Problem card of two flow files names both and asks to delete one ([#239](https://github.com/verdikt-sh/verdikt/issues/239)) ([10e7511](https://github.com/verdikt-sh/verdikt/commit/10e75112dbd9c7866318f01b856f68ed31ec1cc2))
* **reader:** keep the initial prompt among a task's artifacts ([#241](https://github.com/verdikt-sh/verdikt/issues/241)) ([66bcb59](https://github.com/verdikt-sh/verdikt/commit/66bcb59bbc1656cfec541b4c6a9075c2b11ace16))
* **reader:** the branch line names the branch without an "On" that reads as the task's state ([#243](https://github.com/verdikt-sh/verdikt/issues/243)) ([029978e](https://github.com/verdikt-sh/verdikt/commit/029978ea6284b3c095010f3a3813ceb0bf4c8937))
* **sidebar:** a folded task stays folded when the right panel changes ([#238](https://github.com/verdikt-sh/verdikt/issues/238)) ([c475f5c](https://github.com/verdikt-sh/verdikt/commit/c475f5c7d5a627a231de7488b84881f68485addc))
* **sync:** a session the keychain cannot read keeps the organisation attached ([#234](https://github.com/verdikt-sh/verdikt/issues/234)) ([11c0cc1](https://github.com/verdikt-sh/verdikt/commit/11c0cc17eb4a1ec5cc0e079ec2a7bd4e89352aa7))
* **task-view:** Turn on keeps the user on the task's page and opens no shell ([#240](https://github.com/verdikt-sh/verdikt/issues/240)) ([17e1ab8](https://github.com/verdikt-sh/verdikt/commit/17e1ab8e40d13976b4529e75c4ff7b4d7197b2fb))
* **task-work:** follow a task's worktree leaving and coming back while its screen stays open ([#235](https://github.com/verdikt-sh/verdikt/issues/235)) ([8e4f23f](https://github.com/verdikt-sh/verdikt/commit/8e4f23f773083fac4df99332d7ecc18f0a0177a6))

## [0.5.0](https://github.com/verdikt-sh/verdikt/compare/v0.4.0...v0.5.0) (2026-12-06)


### Features

* **comments:** approve leaves an open Looks good thread ([#179](https://github.com/verdikt-sh/verdikt/issues/179)) ([4e68cbd](https://github.com/verdikt-sh/verdikt/commit/4e68cbdc8f90b8170845f77258d3ee76bd0e780d))
* **document:** a task's documents are the files of its task folder only ([#193](https://github.com/verdikt-sh/verdikt/issues/193)) ([09f58ee](https://github.com/verdikt-sh/verdikt/commit/09f58ee662d1a529f2a73e13d369735766b03b66))
* **notification:** a system notification names the session, says what happens and shows plain text ([#184](https://github.com/verdikt-sh/verdikt/issues/184)) ([d3caa8e](https://github.com/verdikt-sh/verdikt/commit/d3caa8eeb64bb8e2a6652572c9d4e94046a18066))
* **notifications:** a session keeps one banner, and the one that needs the user wins ([#182](https://github.com/verdikt-sh/verdikt/issues/182)) ([72046d1](https://github.com/verdikt-sh/verdikt/commit/72046d1211a16315dc73c1e0de7f67d5011eb02b))
* **sidebar:** a task's row opens its task view ([#180](https://github.com/verdikt-sh/verdikt/issues/180)) ([ca7f604](https://github.com/verdikt-sh/verdikt/commit/ca7f604239ca920bc67a0325bfcbc6b428b98014))
* **task-view:** come back to a task's view where it was left ([#183](https://github.com/verdikt-sh/verdikt/issues/183)) ([d62702a](https://github.com/verdikt-sh/verdikt/commit/d62702afe0d017a7a8d3ed6255e466fe43484709))


### Bug Fixes

* **comments:** wrap long words and fold comments longer than six lines ([#173](https://github.com/verdikt-sh/verdikt/issues/173)) ([82b9098](https://github.com/verdikt-sh/verdikt/commit/82b90980b77810d34a53c499059a63d78b13edc2))
* **deps:** bump transitive minimatch 11.0.9 to 11.0.10 ([#156](https://github.com/verdikt-sh/verdikt/issues/156)) ([809d70b](https://github.com/verdikt-sh/verdikt/commit/809d70b2e5834d53116f8d0b88c04842a76f5ab2))
* **flow:** a flow file may end in .yml and its flow problem shows where in the file it lies ([#177](https://github.com/verdikt-sh/verdikt/issues/177)) ([ac46414](https://github.com/verdikt-sh/verdikt/commit/ac464143748c18015406178b48e3e8dc1b3f291e))
* **reader:** keep a document's tab open when its deletion fails, and say why ([#176](https://github.com/verdikt-sh/verdikt/issues/176)) ([1703c77](https://github.com/verdikt-sh/verdikt/commit/1703c7794cef427ffeefae8e24e08827391ddec7))
* **session:** keep each agent's pending requests while a subagent runs a tool ([#178](https://github.com/verdikt-sh/verdikt/issues/178)) ([63a0613](https://github.com/verdikt-sh/verdikt/commit/63a06135555ecd0442b181fb11eb241868d04fea))
* **task-work:** hide the flow's Next step while the task's worktree is missing ([#174](https://github.com/verdikt-sh/verdikt/issues/174)) ([4eb291a](https://github.com/verdikt-sh/verdikt/commit/4eb291a57da5cf705ef4894721266ec1f6d0e085))
* **web:** keep a section title on its line when the section has an action ([#175](https://github.com/verdikt-sh/verdikt/issues/175)) ([41ca3ff](https://github.com/verdikt-sh/verdikt/commit/41ca3ff57e88b7f196180326fa50064236a12e24))

## [0.4.0](https://github.com/verdikt-sh/verdikt/compare/v0.3.0...v0.4.0) (2026-12-05)


### Features

* **comments:** approve a passage from the selection bubble, close a new comment with a cross ([#135](https://github.com/verdikt-sh/verdikt/issues/135)) ([079a28b](https://github.com/verdikt-sh/verdikt/commit/079a28bef17a202e51e9fd31a5d4caf1dec69303))
* **comments:** render inline Markdown in a comment's body ([#114](https://github.com/verdikt-sh/verdikt/issues/114)) ([9c08dd3](https://github.com/verdikt-sh/verdikt/commit/9c08dd3965e7d34390e1842e7cc75289f12d0e3c)), closes [#69](https://github.com/verdikt-sh/verdikt/issues/69)
* **comments:** show unread comments from other members and mark them read ([#129](https://github.com/verdikt-sh/verdikt/issues/129)) ([28d86e3](https://github.com/verdikt-sh/verdikt/commit/28d86e3b427468297dbf30d8c5d0a9e4e2f4c66a))
* **flow:** run and list flows of skills, with organisation flows from a plugin repository ([#131](https://github.com/verdikt-sh/verdikt/issues/131)) ([311294c](https://github.com/verdikt-sh/verdikt/commit/311294cbdc7f80e49a776da43fc3a928a9f0d5f6))
* **notification:** tell the user when a session finishes, needs them or a comment arrives ([#130](https://github.com/verdikt-sh/verdikt/issues/130)) ([318eae4](https://github.com/verdikt-sh/verdikt/commit/318eae4e756fce6a9ccb9338435095029eaedcbb))
* **reader:** delete a document of the task folder from its header or the files list ([#113](https://github.com/verdikt-sh/verdikt/issues/113)) ([b432d64](https://github.com/verdikt-sh/verdikt/commit/b432d64cb57ad16fd0516952985c7b8db78c0bc3)), closes [#66](https://github.com/verdikt-sh/verdikt/issues/66)
* **reader:** show the path in the header and give each copy its own control ([#127](https://github.com/verdikt-sh/verdikt/issues/127)) ([f6b21a4](https://github.com/verdikt-sh/verdikt/commit/f6b21a420306f3fc3b214a091490e9fdfa458321))
* **reader:** zoom HTML documents with a pinch ([#128](https://github.com/verdikt-sh/verdikt/issues/128)) ([e6d993e](https://github.com/verdikt-sh/verdikt/commit/e6d993e9814d116c2d47d5bba9f31acf82bf559c))
* **task-panel:** bring each task and session back as it was left ([#134](https://github.com/verdikt-sh/verdikt/issues/134)) ([da56500](https://github.com/verdikt-sh/verdikt/commit/da565000936199d6b0c294443cd8e8a2dda25f25))
* **task-view:** move the sessions above the documents before the documents lose a column ([#112](https://github.com/verdikt-sh/verdikt/issues/112)) ([3c291a1](https://github.com/verdikt-sh/verdikt/commit/3c291a137dfb8067a37d2681f14afc5927cd51b8)), closes [#58](https://github.com/verdikt-sh/verdikt/issues/58)
* **task-view:** open every task's documents in the Grid or List view last picked ([#111](https://github.com/verdikt-sh/verdikt/issues/111)) ([e048fb8](https://github.com/verdikt-sh/verdikt/commit/e048fb83cc6d9aa95a2ef51b513f3d7fb23818c1)), closes [#70](https://github.com/verdikt-sh/verdikt/issues/70)


### Bug Fixes

* **deps:** bump transitive glob to 14.0.6 ([#133](https://github.com/verdikt-sh/verdikt/issues/133)) ([767b55c](https://github.com/verdikt-sh/verdikt/commit/767b55cefd42ca8ec1d9d5c3d91c222e070b4396))
* **deps:** override cross-spawn and glob to patched versions ([#123](https://github.com/verdikt-sh/verdikt/issues/123)) ([660f74e](https://github.com/verdikt-sh/verdikt/commit/660f74e0de37760736eb96184e8112366896b5d6))
* **terminal:** send Shift+Enter to Claude as a new line in a session ([#110](https://github.com/verdikt-sh/verdikt/issues/110)) ([2b71424](https://github.com/verdikt-sh/verdikt/commit/2b714244a8aa34041c269d7b55474fc501aa518a)), closes [#65](https://github.com/verdikt-sh/verdikt/issues/65)

## [0.3.0](https://github.com/verdikt-sh/verdikt/compare/v0.2.2...v0.3.0) (2026-12-03)


### Features

* **desktop:** build and run from source on Linux, and lint and unit-test on Linux runners ([#91](https://github.com/verdikt-sh/verdikt/issues/91)) ([aed0b54](https://github.com/verdikt-sh/verdikt/commit/aed0b54feb8b10365717271059717420471264aa))
* **desktop:** Linux shortcuts and window ([#89](https://github.com/verdikt-sh/verdikt/issues/89)) ([558d2b8](https://github.com/verdikt-sh/verdikt/commit/558d2b82d3a2147856229c189693c739b2813896))
* **open-in:** find and open Linux apps, and say how to get a keyring ([#90](https://github.com/verdikt-sh/verdikt/issues/90)) ([bd74ea3](https://github.com/verdikt-sh/verdikt/commit/bd74ea3f72fb3092cad14a4b8343cfd3c02f9678))
* **process:** read the process table from /proc on Linux, and find orphans under any ancestor ([#87](https://github.com/verdikt-sh/verdikt/issues/87)) ([54afe62](https://github.com/verdikt-sh/verdikt/commit/54afe62f3e5ddb7b513c8ba91ed4952b7111679c))
* **release:** ship a Linux deb, and run the end-to-end core on Linux ([#92](https://github.com/verdikt-sh/verdikt/issues/92)) ([fe4878a](https://github.com/verdikt-sh/verdikt/commit/fe4878ae355aede26a7ad0c13333cdeca6b5c3ff))
* **web:** speak of this device, not this Mac ([#88](https://github.com/verdikt-sh/verdikt/issues/88)) ([72ba5a5](https://github.com/verdikt-sh/verdikt/commit/72ba5a541830c9d172ec042c4909771081e680d1))

## [0.2.2](https://github.com/verdikt-sh/verdikt/compare/v0.2.1...v0.2.2) (2026-12-02)


### Bug Fixes

* **command-menu:** run the best match on an early Enter and keep the keys typed right after ⌘K ([#74](https://github.com/verdikt-sh/verdikt/issues/74)) ([789b2ed](https://github.com/verdikt-sh/verdikt/commit/789b2ed77b170f14b0c429b745e69d4f078886da))
* **new-task:** center the prompt and cap its height on both screens ([#77](https://github.com/verdikt-sh/verdikt/issues/77)) ([bf48b4d](https://github.com/verdikt-sh/verdikt/commit/bf48b4dd45cc29701f66a8af5cfbd4715968c9a6))
* **new-task:** keep the Fast toggle's label short when it is on ([#78](https://github.com/verdikt-sh/verdikt/issues/78)) ([7b495b9](https://github.com/verdikt-sh/verdikt/commit/7b495b9b9bed9ee78f761d192432c5088a0ac760))
* **reader:** close the find bar on Escape from anywhere in the document's tab ([#83](https://github.com/verdikt-sh/verdikt/issues/83)) ([4b10170](https://github.com/verdikt-sh/verdikt/commit/4b1017037082404b68b23b356ae8d873569badf1))
* **reader:** list a picked-up task's documents in its panel while no tab is open ([#72](https://github.com/verdikt-sh/verdikt/issues/72)) ([6f1a2cb](https://github.com/verdikt-sh/verdikt/commit/6f1a2cb792d325ca44d69489c58671dfa2f528e2))
* **reader:** toggle a comment thread from a click on its highlighted passage ([#84](https://github.com/verdikt-sh/verdikt/issues/84)) ([866791c](https://github.com/verdikt-sh/verdikt/commit/866791c43cb8d245b11f69ddfda65b551235885d))
* **settings:** list only the repositories with a trusted script under Repositories you trust ([#80](https://github.com/verdikt-sh/verdikt/issues/80)) ([ea4216a](https://github.com/verdikt-sh/verdikt/commit/ea4216adda3c1011fbb5cfff369c8bf6af81873a))
* **settings:** scroll the text given to agents inside its box, not the page ([#79](https://github.com/verdikt-sh/verdikt/issues/79)) ([56f1676](https://github.com/verdikt-sh/verdikt/commit/56f1676121144764162e1d4d2e3d370726f07a18))
* **shell:** keep Show right panel on a task page whose hidden panel reads a document ([#81](https://github.com/verdikt-sh/verdikt/issues/81)) ([22d0bae](https://github.com/verdikt-sh/verdikt/commit/22d0bae14c3ef65f788af998f938a1d724a95964))
* **sync:** forget the left organisation's pokes when another one is attached ([#71](https://github.com/verdikt-sh/verdikt/issues/71)) ([4f29350](https://github.com/verdikt-sh/verdikt/commit/4f293506dcfc4288430136c593955c9511825a2a))
* **task-view:** show a picked-up task's On or Off state and its Turn off ([#82](https://github.com/verdikt-sh/verdikt/issues/82)) ([f2a3ad5](https://github.com/verdikt-sh/verdikt/commit/f2a3ad59ff43b945281f0e297e54d45779fc1788))
* **terminal:** keep the same grid and cell size on every screen ([#73](https://github.com/verdikt-sh/verdikt/issues/73)) ([0e7098f](https://github.com/verdikt-sh/verdikt/commit/0e7098fe275690f4b5c29ef102d4c5c4db171a46))

## [0.2.1](https://github.com/verdikt-sh/verdikt/compare/v0.2.0...v0.2.1) (2026-12-01)


### Bug Fixes

* **team:** make a picked-up task its member task, and let it be put down ([#42](https://github.com/verdikt-sh/verdikt/issues/42)) ([68a2b35](https://github.com/verdikt-sh/verdikt/commit/68a2b35ef04992e471d50985d3e00f2b04267a80))

## [0.2.0](https://github.com/verdikt-sh/verdikt/compare/v0.1.1...v0.2.0) (2026-11-30)


### Features

* each member is named by the name of their account on the server ([#13](https://github.com/verdikt-sh/verdikt/issues/13)) ([2a93370](https://github.com/verdikt-sh/verdikt/commit/2a93370636fca45e20629bea5906f6a40eabaa35))
* **sync:** a task carries the remote of its repository ([#8](https://github.com/verdikt-sh/verdikt/issues/8)) ([739ced3](https://github.com/verdikt-sh/verdikt/commit/739ced341e5cc44534c046773c743d2482904abe))
* **team:** pick up a member task, with read-only copies of its documents ([#12](https://github.com/verdikt-sh/verdikt/issues/12)) ([3d8bc52](https://github.com/verdikt-sh/verdikt/commit/3d8bc52b8b5ba2b8ee0e8f52a7d5586f2165bf9b))
* **web:** Copy for agent puts the comments on the clipboard, with no dialog ([#18](https://github.com/verdikt-sh/verdikt/issues/18)) ([930bd1b](https://github.com/verdikt-sh/verdikt/commit/930bd1bada4e3a28c514b658c80d671ec4cd679d))


### Bug Fixes

* **app:** polish toasts, comments, panels, unread marks, board, stages, window controls ([#25](https://github.com/verdikt-sh/verdikt/issues/25)) ([f903285](https://github.com/verdikt-sh/verdikt/commit/f9032853d9bcef752d20b91f21806479ded58d33))
* **deps:** move mermaid to 12 so the reader's katex gets its security fix ([#27](https://github.com/verdikt-sh/verdikt/issues/27)) ([d4ee827](https://github.com/verdikt-sh/verdikt/commit/d4ee8276eaae3840a2a8a7df9b5e4bc6126dd659))
* **reader:** one Copy menu copies the contents, path and link, with a check instead of a toast ([#28](https://github.com/verdikt-sh/verdikt/issues/28)) ([9a94492](https://github.com/verdikt-sh/verdikt/commit/9a94492bbc6488e4d6318b663d36e921d810cba0))
* **reader:** tighter file search, a quieter header and tab bar, and no comment column ([#26](https://github.com/verdikt-sh/verdikt/issues/26)) ([b8548a0](https://github.com/verdikt-sh/verdikt/commit/b8548a0aff5d684c12a9b1f79e93edb8736a208a))
* **session:** the agent instruction says what Verdikt lists and renders ([#23](https://github.com/verdikt-sh/verdikt/issues/23)) ([9436057](https://github.com/verdikt-sh/verdikt/commit/943605717fbf512c75439755694554819a890117))
* **sync:** the server refuses a document on a task another member owns ([#6](https://github.com/verdikt-sh/verdikt/issues/6)) ([1d69f4e](https://github.com/verdikt-sh/verdikt/commit/1d69f4e2e8f3427a797b7cf4c1f4a640c0aad147))
* **task-view:** offer no rename, archive or turn on a picked-up task ([#16](https://github.com/verdikt-sh/verdikt/issues/16)) ([3f0960b](https://github.com/verdikt-sh/verdikt/commit/3f0960bf4dc8c51bfad29d7dcf527eb7dbb1c35a))
* **team:** name the pick-up repository up front, lock its session, and let it add one ([#33](https://github.com/verdikt-sh/verdikt/issues/33)) ([0a7000b](https://github.com/verdikt-sh/verdikt/commit/0a7000b83361ceede43b52d8ac5ca68455579ddf))
* **terminal:** ⌘ shortcuts work in the terminal, the wheel keeps scrolling, ⌘-click shows a path ([#9](https://github.com/verdikt-sh/verdikt/issues/9)) ([e39a58e](https://github.com/verdikt-sh/verdikt/commit/e39a58e040798cbcc5c40a2b29ef469567a756c0))
* **web:** move the tab strip's styles to the reader's chunk, and track performance without budgets ([#34](https://github.com/verdikt-sh/verdikt/issues/34)) ([ee02c80](https://github.com/verdikt-sh/verdikt/commit/ee02c80d39043eaebec523460814ca3f692cabbf))

## [0.1.1](https://github.com/verdikt-sh/verdikt/compare/v0.1.0...v0.1.1) (2026-11-29)


### Bug Fixes

* **task-work:** read a launch run once when its screen gives way mid-read ([a744fa5](https://github.com/verdikt-sh/verdikt/commit/a744fa5e7aee83ebfad0ec80433a22e171786ffe))

## 0.1.0 (2026-11-29)


### Features

* **brand:** give Verdikt its logo, the "V." mark ([711def7](https://github.com/verdikt-sh/verdikt/commit/711def741a0f16d540a0729395d52385cf120542))
* **core:** copy the core package ([e94d5e7](https://github.com/verdikt-sh/verdikt/commit/e94d5e7aac648c9935d6c3f2ccfa0932ec276752))
* **db:** copy the database package ([bdd8d96](https://github.com/verdikt-sh/verdikt/commit/bdd8d9616d0aaf46fa4c6233995b2cc9b31c5230))
* **desktop:** copy the desktop app ([bd871e5](https://github.com/verdikt-sh/verdikt/commit/bd871e5f312a68de933ae3855b00cd03eecbd0a1))
* **desktop:** log each host port the broker gives and the page adopts ([8c83ff0](https://github.com/verdikt-sh/verdikt/commit/8c83ff0bb058befc0f357b0e63534c44e85d3e8f))
* **host:** copy the host package ([d55c690](https://github.com/verdikt-sh/verdikt/commit/d55c69082c09b6d312c285c1c2d42cd03589ce24))
* **lint:** check the hover tints of the design system in lint:token-contrast ([561b454](https://github.com/verdikt-sh/verdikt/commit/561b4544398f826991f3d1f5a2a9a0edd267bd46))
* **lint:** format and lint every touched file, untracked ones included (G9) ([889bec0](https://github.com/verdikt-sh/verdikt/commit/889bec04130288c56bff5598f4dc0dfe3458ae6d))
* **lint:** hold every tsdown config to conditionNames ["source"] ([1413d16](https://github.com/verdikt-sh/verdikt/commit/1413d169895219197864bdcfba527b2a6a64cfe9))
* **lint:** refuse React.lazy in the web app ([89bcf1f](https://github.com/verdikt-sh/verdikt/commit/89bcf1fa753a946b4c750c2f75b4fb269405f08b))
* **logging:** copy the logging package ([1a80245](https://github.com/verdikt-sh/verdikt/commit/1a80245b34b38ae0974be09288b659be41d39747))
* **release:** tell of a newer release in the sidebar ([b623719](https://github.com/verdikt-sh/verdikt/commit/b6237199bae3dea23616960c7687aa14c08e98ab))
* **sdk:** copy the host contract package ([8a49960](https://github.com/verdikt-sh/verdikt/commit/8a49960d50646cf3951690066c34fa4c498626b4))
* **server-contract:** copy the server contract package ([e5bbe44](https://github.com/verdikt-sh/verdikt/commit/e5bbe44dd6ac9c6884b5ce5d99b19c6c6b24ec7d))
* **server:** copy the server app ([cb66ad4](https://github.com/verdikt-sh/verdikt/commit/cb66ad4e0cdcc905622c4619292971396795acbe))
* **server:** wait for an unreachable database instead of exiting ([8b19249](https://github.com/verdikt-sh/verdikt/commit/8b19249f69f3e04050771075d2e577f1ea283e2f))
* **sync:** answer 426 to a poke request a proxy stripped of its upgrade ([dd24ce5](https://github.com/verdikt-sh/verdikt/commit/dd24ce547c78b107bf03d079449fdc489dd3a931))
* **sync:** keep the server's reached number from push answers and pull the echo in the same run ([2840c7b](https://github.com/verdikt-sh/verdikt/commit/2840c7b8c02728d3cf09401ccf14242fb78169dc))
* **sync:** retry a lost poke socket six times at most, respecting Retry-After ([fc9f37d](https://github.com/verdikt-sh/verdikt/commit/fc9f37da01807ec6e86d84773606f96ee5e95f79))
* **sync:** retry once after the server's Retry-After when it is busy ([a366960](https://github.com/verdikt-sh/verdikt/commit/a366960a7eb21a19be834884d101e7525e6b9524))
* **sync:** say syncing until every outbox is empty and the pull reached what the server announced ([3e1c86c](https://github.com/verdikt-sh/verdikt/commit/3e1c86c765bc0f604de273cc520e2fbdfd088b1f))
* **task:** read a task on across a relaunch as Paused, with Resume ([4cfcdf7](https://github.com/verdikt-sh/verdikt/commit/4cfcdf757174c081ca6ae3ce5116c11f0c411df0))
* **web:** copy the web app ([4659822](https://github.com/verdikt-sh/verdikt/commit/4659822e3d9d5c8f9c9324059ed3e1b286eda88d))


### Bug Fixes

* **ci:** let anyone who can write to the repository past the pull request policy ([2ce8918](https://github.com/verdikt-sh/verdikt/commit/2ce89184645f9898c27c026f03c316036315053a))
* **ci:** name pnpm's version in devEngines so the CI's pnpm setup accepts it ([addf347](https://github.com/verdikt-sh/verdikt/commit/addf3470c55ec85bb980a25ce4fff3d4685f88b0))
* **claude:** refuse pnpx and pnpm dlx only where they run (F14) ([1f8ce67](https://github.com/verdikt-sh/verdikt/commit/1f8ce674f707b6ab142f98d1147727dab502ecf0))
* **core:** drop a poke socket that hears nothing for 75 seconds ([2daee5b](https://github.com/verdikt-sh/verdikt/commit/2daee5b3a247d623322be673af4a06c6749d2608))
* **core:** import the script log's TextDecoder from node:util ([bb68c5b](https://github.com/verdikt-sh/verdikt/commit/bb68c5b44bb9006b2d38f6267c57badbb5eb927e))
* **desktop:** give the app's host boot budget a variable of its own ([6793acc](https://github.com/verdikt-sh/verdikt/commit/6793acceddf47ceac4596ce325bf36b8d65628b0))
* **desktop:** let the main bundle resolve require() to CommonJS ([5cc4f14](https://github.com/verdikt-sh/verdikt/commit/5cc4f14b0c1826da15b90f82949617791ec136cf))
* **desktop:** point the Help menu and the CLI's homepage to the GitHub repository ([ebd13b1](https://github.com/verdikt-sh/verdikt/commit/ebd13b1dbf0a7e43a0564ba469dfed3013202f4c))
* **document:** finish the scans a signal started before the app closes ([037dee4](https://github.com/verdikt-sh/verdikt/commit/037dee4075bceabbf4f54b1953fc9a82a2e65e6b))
* **document:** run the scans of one task one after another ([7325ae3](https://github.com/verdikt-sh/verdikt/commit/7325ae34304f975868c2586a8333b10d2520f63f))
* **lint:** check personal info only for whoever keeps a personal list ([c5130c3](https://github.com/verdikt-sh/verdikt/commit/c5130c31e34127fe2ac6cc092370ed1555f94e16))
* **lint:** lift the line limit on specs and say how to share code ([050ec52](https://github.com/verdikt-sh/verdikt/commit/050ec52617e0ea7e69f243e4a65bb77fc72331eb))
* **lint:** narrow rules that refused sound code (F12) ([9d96534](https://github.com/verdikt-sh/verdikt/commit/9d965346c3893545e74a88b64583a27d7871b093))
* **lint:** renumber colliding ADRs over the whole branch, after the rebase (F15) ([18461f1](https://github.com/verdikt-sh/verdikt/commit/18461f18d485475aa771e4f4ace195aa03c1706f))
* **lint:** turn the rules the docs only stated into checks (F17) ([ece5854](https://github.com/verdikt-sh/verdikt/commit/ece58544603c209521c018a7cd42c28dd9047aa3))
* **lint:** waive the Node.js runtime pnpm installs, whose license reads as Unknown on the CI ([cff46d2](https://github.com/verdikt-sh/verdikt/commit/cff46d29492b9e942adf1cbe92f956872a9b30c5))
* **reader:** list the worktree's files again when the search gets the focus ([9cf9d7e](https://github.com/verdikt-sh/verdikt/commit/9cf9d7ed93ab18c4e8a60cd7002d5abc77cdb3a2))
* **release:** keep latest on the newest release and date the changelog from baseline ([236299d](https://github.com/verdikt-sh/verdikt/commit/236299d1bc2d9a12813d7974909c8d6e4fad0dc4))
* **release:** tell of a release only once both its dmgs are uploaded ([c72090d](https://github.com/verdikt-sh/verdikt/commit/c72090dd151c4837990544b9147155bb10064bbd))
* **server:** drop a change feed connection whose database stopped answering ([d92cb83](https://github.com/verdikt-sh/verdikt/commit/d92cb83e82fb7bd433bfa91c22cfe11d5585f874))
* **session-status:** keep the app's feeds open while Settings shows ([3b9585a](https://github.com/verdikt-sh/verdikt/commit/3b9585ad063a4aa55ec8debcede2144169890ff4))
* **session-status:** tell the host no session only when it may hold one ([306cd5d](https://github.com/verdikt-sh/verdikt/commit/306cd5d1d8ac41c53a8ea03e2c2d96fc5e3c63da))
* **sidebar:** move the selection with the arrows and open a task on Enter ([bab0354](https://github.com/verdikt-sh/verdikt/commit/bab03540122ad3d776afa05f813e91af5d44e6da))
* **sync:** hear a second server restart once a recovery series ended ([47ceb54](https://github.com/verdikt-sh/verdikt/commit/47ceb54d9c995d7540b919a3cc470236547b3c24))
* **sync:** keep a pulled row whose visibility this app does not know ([f8c4804](https://github.com/verdikt-sh/verdikt/commit/f8c48040f09aceb2a8b9185fc6c8446f9848647f))
* **sync:** let a Retry-After only postpone the next check of a series ([eae35cc](https://github.com/verdikt-sh/verdikt/commit/eae35cc51410d6be17bbaf8734ab2fbff54e47f1))
* **task:** read the task list only while it is not read yet or out of date ([21119e6](https://github.com/verdikt-sh/verdikt/commit/21119e626b5af7b3f6621970f1c6fd53223b2dda))
* **terminal:** keep how a session's claude ended when its page closes the terminal after it ([622cf6e](https://github.com/verdikt-sh/verdikt/commit/622cf6ecd63e204b7246897bf1a4215160ffa76f))
* **terminal:** leave the focus in a menu the user opened ([bc6a898](https://github.com/verdikt-sh/verdikt/commit/bc6a898947bd81539fa89392ba8c1594ffcde93e))
* **web:** darken the light destructive ink so a hovered button stays legible ([3f3cbce](https://github.com/verdikt-sh/verdikt/commit/3f3cbcef269645362b8a42936082a124e26409a7))
* **web:** follow a restore again after each read, even in the same millisecond ([2bcfd68](https://github.com/verdikt-sh/verdikt/commit/2bcfd68dc86f87c37321f5aaa36a5bf175906187))
* **web:** keep the virtual lists' own ref on their scroll element ([d8a10de](https://github.com/verdikt-sh/verdikt/commit/d8a10deab8c648a3b195d5de9431c99d121697b4))
* **web:** land on a fresh task list once a sync marked the one already read as out of date ([bc1fca2](https://github.com/verdikt-sh/verdikt/commit/bc1fca208a660a782e7c252b551f64fbf109e619))
* **web:** leave a trace when the terminal fails to load ahead of time ([d833776](https://github.com/verdikt-sh/verdikt/commit/d83377665b3fb4d5155c88a9bca7fa9d374c71c9))
* **web:** leave Settings without waiting for the task list ([5efc921](https://github.com/verdikt-sh/verdikt/commit/5efc921131b358584c53c4a4fc1074f2cfafca1e))
* **web:** let cn read the theme's text sizes ([8cb4643](https://github.com/verdikt-sh/verdikt/commit/8cb4643d3144ec08f12f97713003584118399e7e))
* **web:** read a task being created as on, and offer Turn off for a task left on ([59b6775](https://github.com/verdikt-sh/verdikt/commit/59b677595a937205266d19c40412d5881b05e3e4))
* **web:** read the newer release again a day later while the app stays open ([ac1915e](https://github.com/verdikt-sh/verdikt/commit/ac1915e8ad12a086390b40b18d9e7d16f61db4ae))
* **web:** select the open row again when its task or session is opened again ([83109ea](https://github.com/verdikt-sh/verdikt/commit/83109eae45b84cdf308a00a8c53719a7fefdd58d))
* **web:** show syncing during the unreachable grace and read pulled lists before the status ([c184f20](https://github.com/verdikt-sh/verdikt/commit/c184f20100f1ad9bba8718e68643b48e044a9118))
* **web:** show the loading indicator only once a load outlasts 300 ms ([fc786d4](https://github.com/verdikt-sh/verdikt/commit/fc786d4f46b46ca9f8bad1345e10daaad7058620))


### Performance Improvements

* **command-menu:** never index the whole task list inside a keystroke ([441a56e](https://github.com/verdikt-sh/verdikt/commit/441a56e88ce2a9421d53e52965bb79004be82bfc))
* **comments:** show the comments as soon as their code is in ([0eec1db](https://github.com/verdikt-sh/verdikt/commit/0eec1db7a0183c9b329d1f998fcbc900f9908ae2))
* **comments:** style and lay out only the outdated cards on screen ([db7ca8f](https://github.com/verdikt-sh/verdikt/commit/db7ca8fb3476593571a0adfc1ac0d63402b5769b))
* **reader:** show the panel as soon as its code is in ([0371d60](https://github.com/verdikt-sh/verdikt/commit/0371d6032557f368ce9a684dd998ea945a02ad42))
* **sync:** keep an upload's renders inside its card and the sidebar's foot ([81d1b5e](https://github.com/verdikt-sh/verdikt/commit/81d1b5eeea1e584c9738b6c535e4e0a2a7df7ee9))
* **terminal:** load the terminal while the app is idle ([982c064](https://github.com/verdikt-sh/verdikt/commit/982c0640e3c07295d9334811c720cc3ead85d92e))
* **web:** read the task list from the cache when a screen opens ([e5a9545](https://github.com/verdikt-sh/verdikt/commit/e5a95453fb5a0f1e186af3c6b432a962ca280256))
* **web:** show every split part as soon as its code is in ([683f68c](https://github.com/verdikt-sh/verdikt/commit/683f68ccd8f6e2e8546835f9c987cf3e130af9d5))
