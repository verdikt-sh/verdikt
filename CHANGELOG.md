# Changelog

## [0.10.0](https://github.com/verdikt-sh/verdikt/compare/v0.9.0...v0.10.0) (2027-01-02)


### Features

* **automations:** a tool starts an automation, one run for each thing it finds ([#739](https://github.com/verdikt-sh/verdikt/issues/739)) ([6fd0f2b](https://github.com/verdikt-sh/verdikt/commit/6fd0f2beffc01829c4480484e58d8b0fef9b29d6))
* **automations:** let a tool of the repo start its automations ([#752](https://github.com/verdikt-sh/verdikt/issues/752)) ([dc2d7cf](https://github.com/verdikt-sh/verdikt/commit/dc2d7cfb609f4102eefe87bff7184a08cd440f91))
* **flows:** a step of Codex or Grok plays in a session, like one of Claude ([#709](https://github.com/verdikt-sh/verdikt/issues/709)) ([9958203](https://github.com/verdikt-sh/verdikt/commit/9958203c2523dabdd073a05e8ce06721b7da35b2))
* **keep-awake:** keep the computer awake while a task works ([#699](https://github.com/verdikt-sh/verdikt/issues/699)) ([ffe6943](https://github.com/verdikt-sh/verdikt/commit/ffe6943e1eca68f2cdbfdb749ddaa91beaa2ccf6))
* **notifications:** send notifications to personal tools and answer from them ([#698](https://github.com/verdikt-sh/verdikt/issues/698)) ([c5ed1a8](https://github.com/verdikt-sh/verdikt/commit/c5ed1a8c4ce9f2a8157dd62bf302e599c5ff799b))


### Bug Fixes

* a task file never leaves its worktree, a link never leaves its token in the log ([#674](https://github.com/verdikt-sh/verdikt/issues/674)) ([5be0d93](https://github.com/verdikt-sh/verdikt/commit/5be0d93e51c29eac29fd10a8348edd6c6f235318))
* **archive:** an archived task keeps the edits git was told not to look at ([#677](https://github.com/verdikt-sh/verdikt/issues/677)) ([4cbd625](https://github.com/verdikt-sh/verdikt/commit/4cbd625fe4660d688ca0c1e563e936e3927133b0))
* **codex:** the verdikt command stays within reach when Codex narrows its shells ([#708](https://github.com/verdikt-sh/verdikt/issues/708)) ([bd053ef](https://github.com/verdikt-sh/verdikt/commit/bd053ef7a69a8df002d1719a07619b035f9ab420))
* **command-menu:** a query typed as the menu opens again is no longer lost ([#693](https://github.com/verdikt-sh/verdikt/issues/693)) ([de227f7](https://github.com/verdikt-sh/verdikt/commit/de227f742ff4f938960c68735b4f7fb056472d40))
* **deps:** override transitive minimatch 11 to 11.0.28 ([#729](https://github.com/verdikt-sh/verdikt/issues/729)) ([6bcdab8](https://github.com/verdikt-sh/verdikt/commit/6bcdab8de9e20366a6e71eac589f09d0d0536769))
* **notifications:** say what to do when an agent is signed out or asks to trust a folder ([#730](https://github.com/verdikt-sh/verdikt/issues/730)) ([47719d3](https://github.com/verdikt-sh/verdikt/commit/47719d3b491957c2d05be41cfbd7060116786117))
* **open-in:** a program or an installer of a worktree is never opened ([#692](https://github.com/verdikt-sh/verdikt/issues/692)) ([3980504](https://github.com/verdikt-sh/verdikt/commit/3980504614fc0a2899f5e97bf8b1f5b8dddc2460))
* **pty:** a shell closes at once ([#690](https://github.com/verdikt-sh/verdikt/issues/690)) ([8944538](https://github.com/verdikt-sh/verdikt/commit/8944538b47ff5a953190c75a6c51c025276db5fa))
* repair the unstable tests, and the bugs of the app behind them ([#736](https://github.com/verdikt-sh/verdikt/issues/736)) ([648bf45](https://github.com/verdikt-sh/verdikt/commit/648bf45a36e03c327f135fa3e3400bd4ef6caa2c))
* **server:** slow uploads and very large pages no longer block the sync ([#685](https://github.com/verdikt-sh/verdikt/issues/685)) ([d3f51ce](https://github.com/verdikt-sh/verdikt/commit/d3f51ce98e592c0b4cdf93e3be115d28e46873ba))
* **sync:** an automation edited while signed out is no longer overwritten ([#675](https://github.com/verdikt-sh/verdikt/issues/675)) ([d040982](https://github.com/verdikt-sh/verdikt/commit/d040982b9ecf254fac72dda5a188a8fffb7a5f4f))
* **team:** a teammate's document is asked of its own organisation only ([#735](https://github.com/verdikt-sh/verdikt/issues/735)) ([4f05ddc](https://github.com/verdikt-sh/verdikt/commit/4f05ddc24542d7f6da0a6324a84d92bafa8571db))
* **terminal:** a late resize no longer ends every terminal, and long pastes arrive ([#678](https://github.com/verdikt-sh/verdikt/issues/678)) ([bca51ab](https://github.com/verdikt-sh/verdikt/commit/bca51ab9d1da8a2809f04a519c12e25bd116e778))
* **terminal:** keep what is typed in a terminal out of the next one ([#710](https://github.com/verdikt-sh/verdikt/issues/710)) ([047d218](https://github.com/verdikt-sh/verdikt/commit/047d218f048f027e3666c70e81d13db22be729c5))


### Performance Improvements

* **flow:** find the step of each uncounted session in one walk of the runs ([#712](https://github.com/verdikt-sh/verdikt/issues/712)) ([57e9b07](https://github.com/verdikt-sh/verdikt/commit/57e9b07a8e4f0d647dbdf8fe4e76f213d7829cad))
* **flow:** read only the oldest run of each archived task to name its flow ([#713](https://github.com/verdikt-sh/verdikt/issues/713)) ([11837b9](https://github.com/verdikt-sh/verdikt/commit/11837b9435f1e1aa211eedc9353755f7f14cc5dd))
* **git:** snapshots, variants and the Runs list start far fewer git processes ([#676](https://github.com/verdikt-sh/verdikt/issues/676)) ([43887c2](https://github.com/verdikt-sh/verdikt/commit/43887c286646cea26b9c1cada55190b461582692))
* **host:** long histories no longer block the app ([#679](https://github.com/verdikt-sh/verdikt/issues/679)) ([da49ac3](https://github.com/verdikt-sh/verdikt/commit/da49ac3c0f2e4d704eaa503a2974b810b80e7fe2))
* **server:** less work per request, and insights work for large organisations ([#684](https://github.com/verdikt-sh/verdikt/issues/684)) ([682eba1](https://github.com/verdikt-sh/verdikt/commit/682eba15bf61361b45614b4a5e94ea5d51d839fd))
* **session:** copy a conversation without rereading every manifest ([#683](https://github.com/verdikt-sh/verdikt/issues/683)) ([ed6127f](https://github.com/verdikt-sh/verdikt/commit/ed6127fd56d2660dd4c7a8fe7b6cf41fb7b6b0eb))
* **web:** a flow that moves no longer makes the page read everything many times ([#680](https://github.com/verdikt-sh/verdikt/issues/680)) ([cc28961](https://github.com/verdikt-sh/verdikt/commit/cc28961a9ee45d4ec75f11230fab8330fde21b22))
* **web:** faster task switches, and long documents scroll at full rate ([#682](https://github.com/verdikt-sh/verdikt/issues/682)) ([f163997](https://github.com/verdikt-sh/verdikt/commit/f1639971306130787b95cfe8a1eb54a6a3f63072))
* **web:** stop endless animations while the window is not focused ([#714](https://github.com/verdikt-sh/verdikt/issues/714)) ([02a292d](https://github.com/verdikt-sh/verdikt/commit/02a292d61d2ff650b30471230ffc3158cbeebbdc))

## [0.9.0](https://github.com/verdikt-sh/verdikt/compare/v0.8.0...v0.9.0) (2026-12-29)


### Features

* **agent-account:** one Claude account per space, Personal or an organisation ([#359](https://github.com/verdikt-sh/verdikt/issues/359)) ([1c15e31](https://github.com/verdikt-sh/verdikt/commit/1c15e31bd1d36822c55eade087d7a670bc67c2c0))
* **agent:** choose Claude, Codex or Grok everywhere ([#666](https://github.com/verdikt-sh/verdikt/issues/666)) ([b6377f4](https://github.com/verdikt-sh/verdikt/commit/b6377f4fde4f9448a5186d24fbb086ea4a9b5499))
* **archive:** an archived item opens read-only from the Archived page ([#637](https://github.com/verdikt-sh/verdikt/issues/637)) ([6780a37](https://github.com/verdikt-sh/verdikt/commit/6780a374a54657994f30bda7cc87ed4881526120))
* **archive:** open a conversation only the organisation's server has ([#639](https://github.com/verdikt-sh/verdikt/issues/639)) ([49d1a52](https://github.com/verdikt-sh/verdikt/commit/49d1a52df678ca6fa5401d29c39c64cd28fc042d))
* **automation:** a run that succeeds archives its own task ([#645](https://github.com/verdikt-sh/verdikt/issues/645)) ([fc0841b](https://github.com/verdikt-sh/verdikt/commit/fc0841b06989949af9634fb1672110304ef9e75e))
* **automation:** a schedule starts runs, and catches up once after a sleep ([#642](https://github.com/verdikt-sh/verdikt/issues/642)) ([f3898bc](https://github.com/verdikt-sh/verdikt/commit/f3898bcc6e7f4dbdb62f38da4f9e59cb839a0827))
* **automation:** an automation comes back on another computer ([#646](https://github.com/verdikt-sh/verdikt/issues/646)) ([9822e2b](https://github.com/verdikt-sh/verdikt/commit/9822e2ba0d75d6e5833b255058504f49b0e5c466))
* **automation:** run a flow with inputs given once, and keep what each run became ([#641](https://github.com/verdikt-sh/verdikt/issues/641)) ([7555961](https://github.com/verdikt-sh/verdikt/commit/75559612c6fa86905c714abc34098d2860671112))
* **automation:** the screens that create, follow and change automations ([#643](https://github.com/verdikt-sh/verdikt/issues/643)) ([a6ec777](https://github.com/verdikt-sh/verdikt/commit/a6ec7770ef8ac01bcbc0ad9ace7cf648db1795d9))
* **automation:** the sidebar groups runs under their automation ([#644](https://github.com/verdikt-sh/verdikt/issues/644)) ([6eb01c5](https://github.com/verdikt-sh/verdikt/commit/6eb01c591a33ee3e618dd03b07935d36f936f27f))
* **cli:** do in the terminal what the app does, with the verdikt command ([#655](https://github.com/verdikt-sh/verdikt/issues/655)) ([8c7278c](https://github.com/verdikt-sh/verdikt/commit/8c7278cabb134c7d399e9a2a97ea8ad367b4f83b))
* **comments:** style inline Markdown as a comment is typed ([#345](https://github.com/verdikt-sh/verdikt/issues/345)) ([3aace08](https://github.com/verdikt-sh/verdikt/commit/3aace0883516865ae56c43c11b30179ae7884bd3))
* **conversation-upload:** a returned task has its conversation copies deleted ([#613](https://github.com/verdikt-sh/verdikt/issues/613)) ([2492160](https://github.com/verdikt-sh/verdikt/commit/2492160047bd714b4b2a5e8b7b4dabf06679222d))
* **conversations:** a member reads back the conversations they sent ([#638](https://github.com/verdikt-sh/verdikt/issues/638)) ([868cc45](https://github.com/verdikt-sh/verdikt/commit/868cc45ad695b603ce5927b9b20a07eed65fb786))
* **cost:** say who a task is for, and what the work of the agents costs ([#658](https://github.com/verdikt-sh/verdikt/issues/658)) ([49ed783](https://github.com/verdikt-sh/verdikt/commit/49ed78388860d35a39cfb85671f50b2a2299cb40))
* **document:** one row per document, with a menu of its versions ([#582](https://github.com/verdikt-sh/verdikt/issues/582)) ([fc96e78](https://github.com/verdikt-sh/verdikt/commit/fc96e7807f8a6fc8593f520da739edfdfad853a3))
* **flow-secret:** a tool gets its keys from Settings, then from the .env ([#629](https://github.com/verdikt-sh/verdikt/issues/629)) ([cb0651a](https://github.com/verdikt-sh/verdikt/commit/cb0651a33d04fa3f5ecc07e8f3a0f8b394b6cd58))
* **flow:** a flow can trust its tools ([#636](https://github.com/verdikt-sh/verdikt/issues/636)) ([3547dea](https://github.com/verdikt-sh/verdikt/commit/3547dea0c7576606c9548a6ee4c0378cf9edbaac))
* **flow:** a flow may ask which skill to run ([#581](https://github.com/verdikt-sh/verdikt/issues/581)) ([d5331ef](https://github.com/verdikt-sh/verdikt/commit/d5331ef17bdc78b703fee729e6bf30181da7b5d6))
* **flow:** a flow stopped on a conflict says which files still hold it ([#570](https://github.com/verdikt-sh/verdikt/issues/570)) ([cb49c2e](https://github.com/verdikt-sh/verdikt/commit/cb49c2e8447b3625b2ef920dfe60c6a12b637b94))
* **flow:** a flow that runs again keeps the labels of its task ([#660](https://github.com/verdikt-sh/verdikt/issues/660)) ([352b36d](https://github.com/verdikt-sh/verdikt/commit/352b36d6217823dfbc8b9ee3cf1b67c05036d978))
* **flow:** a launch opens the page of the task at once ([#580](https://github.com/verdikt-sh/verdikt/issues/580)) ([7f368f5](https://github.com/verdikt-sh/verdikt/commit/7f368f5bd398f70eaa6021da7aaa6f00728cdfff))
* **flow:** a step runs a tool of the project ([#635](https://github.com/verdikt-sh/verdikt/issues/635)) ([3dcca28](https://github.com/verdikt-sh/verdikt/commit/3dcca282e749a701e52f5fe4623d9a39855837bb))
* **flow:** archiving a task keeps its run, and Undo takes it up again ([#602](https://github.com/verdikt-sh/verdikt/issues/602)) ([22a84c1](https://github.com/verdikt-sh/verdikt/commit/22a84c1f369d3b2e94b3c4315da0138d815e0a86))
* **flow:** each run works on its own branch ([#593](https://github.com/verdikt-sh/verdikt/issues/593)) ([e39cf3f](https://github.com/verdikt-sh/verdikt/commit/e39cf3f3d184229634e17fa302153c92a187dac8))
* **flow:** flows as graphs of steps ([#393](https://github.com/verdikt-sh/verdikt/issues/393) to [#425](https://github.com/verdikt-sh/verdikt/issues/425)) ([#431](https://github.com/verdikt-sh/verdikt/issues/431)) ([96945fb](https://github.com/verdikt-sh/verdikt/commit/96945fb33c94d402716850c01fccf6f7aab32455))
* **flow:** flows, skills and MCP servers come from the repo or the user ([#574](https://github.com/verdikt-sh/verdikt/issues/574)) ([b7fdf29](https://github.com/verdikt-sh/verdikt/commit/b7fdf29ec57083ad8e0f7ec09c97f7342d77293f))
* **flow:** run a flow again only when its task changed it ([#583](https://github.com/verdikt-sh/verdikt/issues/583)) ([1ff06dd](https://github.com/verdikt-sh/verdikt/commit/1ff06dd1936141a0343b922e03844a2d6b2bad06))
* **flow:** the page of a task lists its runs, with the code of each ([#598](https://github.com/verdikt-sh/verdikt/issues/598)) ([b29d7d4](https://github.com/verdikt-sh/verdikt/commit/b29d7d4c58896c709d6567f9a795706ac16c1041))
* **flow:** work from an earlier run, and restart a step from the files it had ([#604](https://github.com/verdikt-sh/verdikt/issues/604)) ([d907f04](https://github.com/verdikt-sh/verdikt/commit/d907f04e4ddda6fdaffdfd4f9872ac78f6e0cf1e))
* **flow:** write a flow with Claude, launch it in one panel, and lose no work on the way ([#547](https://github.com/verdikt-sh/verdikt/issues/547)) ([3350248](https://github.com/verdikt-sh/verdikt/commit/3350248d353f1de22456f552b6698be770f970c7))
* **lint:** keep the first screen light, and write down the speed rules ([#558](https://github.com/verdikt-sh/verdikt/issues/558)) ([be1a8fa](https://github.com/verdikt-sh/verdikt/commit/be1a8fab524418983bb29f6cfe046498372d7779))
* **lint:** refuse a call that makes the screen wait for the server ([#567](https://github.com/verdikt-sh/verdikt/issues/567)) ([9dd80e6](https://github.com/verdikt-sh/verdikt/commit/9dd80e6e1ab54f3b73e65da3906338db66f472b0))
* **new-task:** choose the branch a task starts from ([#571](https://github.com/verdikt-sh/verdikt/issues/571)) ([cfcbcc3](https://github.com/verdikt-sh/verdikt/commit/cfcbcc3a59503ed97980bdb670704d5cbcd3be31))
* **new-task:** list suggestions and skills in the inputs of a flow ([#578](https://github.com/verdikt-sh/verdikt/issues/578)) ([69dc103](https://github.com/verdikt-sh/verdikt/commit/69dc103a104231c479710232160f8d70beda0998))
* **new-task:** No flow says whether the repository has a setup script ([#576](https://github.com/verdikt-sh/verdikt/issues/576)) ([34b1075](https://github.com/verdikt-sh/verdikt/commit/34b1075f25b3a974765ce1c54d1aabaf37c02327))
* **server:** delete a member's conversation copies of one task ([#609](https://github.com/verdikt-sh/verdikt/issues/609)) ([360b9ad](https://github.com/verdikt-sh/verdikt/commit/360b9ad8a10e2c8959659796f9c8e5785db3051d))
* **server:** keep the blobs in Cloudflare R2 or any S3-compatible bucket ([#610](https://github.com/verdikt-sh/verdikt/issues/610)) ([82b4914](https://github.com/verdikt-sh/verdikt/commit/82b49148e1bd6b2cff51929c14e6f158b1efe4a6))
* **server:** update the app and the server in one click ([#668](https://github.com/verdikt-sh/verdikt/issues/668)) ([7858ac0](https://github.com/verdikt-sh/verdikt/commit/7858ac02783c98943415161555a3fed33998eff8))
* **settings:** clearer Notifications, Open in and Secrets pages ([#591](https://github.com/verdikt-sh/verdikt/issues/591)) ([b45bc3a](https://github.com/verdikt-sh/verdikt/commit/b45bc3ad98e8a48d75497b68c0ef3a30f0f4b0e6))
* **settings:** nine pages, a search and a gear in the sidebar ([#590](https://github.com/verdikt-sh/verdikt/issues/590)) ([6c4601b](https://github.com/verdikt-sh/verdikt/commit/6c4601bf8a502ad7a14ba86cd80a5bd91f7efce7))
* **settings:** the organisation page puts its members first ([#592](https://github.com/verdikt-sh/verdikt/issues/592)) ([f6776bb](https://github.com/verdikt-sh/verdikt/commit/f6776bbf4ec728f5f1011808823102b9514a50e1))
* **settings:** the Scripts page shows what you trust, then an example to copy ([#616](https://github.com/verdikt-sh/verdikt/issues/616)) ([5c1c9a9](https://github.com/verdikt-sh/verdikt/commit/5c1c9a9da11fae74be5964349f917b013dc65112))
* **shell:** Back and Forward buttons, and ⌃ chords a user can choose on macOS ([#620](https://github.com/verdikt-sh/verdikt/issues/620)) ([a8bbafc](https://github.com/verdikt-sh/verdikt/commit/a8bbafca0dc064421af159d57b9bee5e7773f946))
* **shortcuts:** change, clear and reset each shortcut ([#589](https://github.com/verdikt-sh/verdikt/issues/589)) ([23d9c00](https://github.com/verdikt-sh/verdikt/commit/23d9c002f930421c6f3d548491f5de3351186f3c))
* **sync:** a task can go back from its organisation to Personal ([#612](https://github.com/verdikt-sh/verdikt/issues/612)) ([4aae78c](https://github.com/verdikt-sh/verdikt/commit/4aae78c3cff68e2b17d03abd7221a5e54c5a484c))
* **task-view:** the page of a task offers what a step does ([#587](https://github.com/verdikt-sh/verdikt/issues/587)) ([3bbf6a0](https://github.com/verdikt-sh/verdikt/commit/3bbf6a063489c33a90f2277db8e08ecfc83c6dad))
* **task:** a flow task starts with no page open ([#640](https://github.com/verdikt-sh/verdikt/issues/640)) ([27ff814](https://github.com/verdikt-sh/verdikt/commit/27ff8142bcb7d02f80c19598352b72fb80dd307c))
* **task:** a new task fetches its remote before its worktree is made ([#346](https://github.com/verdikt-sh/verdikt/issues/346)) ([eb09d44](https://github.com/verdikt-sh/verdikt/commit/eb09d445911349cb37e97fd02490f6cb63a0385f))
* **task:** ask before a task moves to an organization ([#608](https://github.com/verdikt-sh/verdikt/issues/608)) ([f554b0c](https://github.com/verdikt-sh/verdikt/commit/f554b0cbd8de831b0a117d13504e227d0b36ab94))
* **theme:** choose among eighteen themes ([#588](https://github.com/verdikt-sh/verdikt/issues/588)) ([f91475c](https://github.com/verdikt-sh/verdikt/commit/f91475ceb1dce4220f84bff5dcceaf957379ad0c))
* **tool:** agents find and run the tools of a project ([#647](https://github.com/verdikt-sh/verdikt/issues/647)) ([5f49e04](https://github.com/verdikt-sh/verdikt/commit/5f49e04cf8c5bd1fded418fecfbe14a306c7b85d))
* **tool:** list and open the tools of a project ([#628](https://github.com/verdikt-sh/verdikt/issues/628)) ([b15ca51](https://github.com/verdikt-sh/verdikt/commit/b15ca51574a48de59d319739248050fe89c5bdd4))
* **tool:** run a tool from its page ([#630](https://github.com/verdikt-sh/verdikt/issues/630)) ([9703c9a](https://github.com/verdikt-sh/verdikt/commit/9703c9a0de6855a2e3cf09bbc2824e36153f4ff4))
* **tool:** tell a tool the task it runs for and its labels ([#669](https://github.com/verdikt-sh/verdikt/issues/669)) ([77b330d](https://github.com/verdikt-sh/verdikt/commit/77b330d2f864fb06a1b36796cd35e78a02d81dd5))
* **tool:** write or change a tool with Claude ([#648](https://github.com/verdikt-sh/verdikt/issues/648)) ([61cc8f9](https://github.com/verdikt-sh/verdikt/commit/61cc8f97a07ab3ba389712383905deaf935660be))
* **trust:** ask about every script before a task is created ([#573](https://github.com/verdikt-sh/verdikt/issues/573)) ([98573da](https://github.com/verdikt-sh/verdikt/commit/98573da813f976b2d31b81024af4335cae627df5))
* **variant:** choose a version from a card that opens its changes and documents ([#575](https://github.com/verdikt-sh/verdikt/issues/575)) ([908bc90](https://github.com/verdikt-sh/verdikt/commit/908bc90e049cff700241942a6e6f5ef2c3ac56c3))
* **variant:** keep the versions not chosen readable after the choice ([#579](https://github.com/verdikt-sh/verdikt/issues/579)) ([734e8fb](https://github.com/verdikt-sh/verdikt/commit/734e8fb6e30ee2bd0e80d434313fc15225661f9f))
* **web:** a shared task can be moved to Personal from its menus ([#614](https://github.com/verdikt-sh/verdikt/issues/614)) ([3439922](https://github.com/verdikt-sh/verdikt/commit/3439922ead9f8b916f998a8296e64d363dc3f767))


### Bug Fixes

* **archive:** a restore that fails or is archived again keeps the task's documents ([#525](https://github.com/verdikt-sh/verdikt/issues/525)) ([19c8e84](https://github.com/verdikt-sh/verdikt/commit/19c8e84b7c7c7e83b5e298658eef5dc878aa6dba))
* **archive:** archiving a task never loses a commit ([#546](https://github.com/verdikt-sh/verdikt/issues/546)) ([bad55d5](https://github.com/verdikt-sh/verdikt/commit/bad55d571b339af251dbba7323f72a1b91b03e3a))
* **comment:** a pull keeps my comments that are in Personal or another organisation ([#611](https://github.com/verdikt-sh/verdikt/issues/611)) ([9088076](https://github.com/verdikt-sh/verdikt/commit/9088076db1c573e13d65eee813adf4fe45ea3491))
* **comment:** comments are counted, ordered and notified as the server has them ([#526](https://github.com/verdikt-sh/verdikt/issues/526)) ([9ef32cf](https://github.com/verdikt-sh/verdikt/commit/9ef32cf87f8d69588a31003dd0068ce4332df83a))
* **deps:** bump transitive es-toolkit to 1.53.1 ([#522](https://github.com/verdikt-sh/verdikt/issues/522)) ([726f27e](https://github.com/verdikt-sh/verdikt/commit/726f27e391b4e19ad3de094a265bbd43fd355cdb))
* **deps:** bump transitive semver to patched versions ([#353](https://github.com/verdikt-sh/verdikt/issues/353)) ([4ad1dee](https://github.com/verdikt-sh/verdikt/commit/4ad1dee9e4e43bac613d7cf6a228bd29b05731ef))
* **flow:** a changed script or MCP server is asked about again, and Run again runs it ([#505](https://github.com/verdikt-sh/verdikt/issues/505)) ([27dcd8d](https://github.com/verdikt-sh/verdikt/commit/27dcd8db231e4d26a842b1921d84d50f75db1c33))
* **flow:** a conflict git cannot mark waits for a person ([#584](https://github.com/verdikt-sh/verdikt/issues/584)) ([65da11e](https://github.com/verdikt-sh/verdikt/commit/65da11ed081a480abe55bdfa1c23328ebe2d0e8c))
* **flow:** a pause holds, and the board and a failed script say what happened ([#569](https://github.com/verdikt-sh/verdikt/issues/569)) ([d246e05](https://github.com/verdikt-sh/verdikt/commit/d246e05755ff0bf51e7bc391525b8c50e2725ce1))
* **flow:** a run can always go on after a failure, a stop or a restart ([#531](https://github.com/verdikt-sh/verdikt/issues/531)) ([4e42f3c](https://github.com/verdikt-sh/verdikt/commit/4e42f3c50b4f9a446d1923d6056c47dbae1b572c))
* **flow:** a run shows what failed, waits or is paused, on the step it happens to ([#507](https://github.com/verdikt-sh/verdikt/issues/507)) ([4136678](https://github.com/verdikt-sh/verdikt/commit/41366785f4b27c631104b52723062aff18152923))
* **flow:** a start that is blocked says why and has a way out ([#499](https://github.com/verdikt-sh/verdikt/issues/499)) ([3eac8f1](https://github.com/verdikt-sh/verdikt/commit/3eac8f1e384ceb3fb62d56d2fe28d1b773425dba))
* **flow:** a step that cannot go on fails with its reason, and an ended run never moves ([#494](https://github.com/verdikt-sh/verdikt/issues/494)) ([3b245f1](https://github.com/verdikt-sh/verdikt/commit/3b245f126620d994764ee5524316afdd0398447b))
* **flow:** a step whose MCP server cannot start says why ([#519](https://github.com/verdikt-sh/verdikt/issues/519)) ([05d25a2](https://github.com/verdikt-sh/verdikt/commit/05d25a25dddc4889fd38fab023f3be2ba41e211e))
* **flow:** a sub-flow that is over restarts only from its parent ([#540](https://github.com/verdikt-sh/verdikt/issues/540)) ([b579df3](https://github.com/verdikt-sh/verdikt/commit/b579df313d3033fefd7e8a0db19a1a02b03b9ed2))
* **flow:** bundle the open flow fixes for the beta ([#515](https://github.com/verdikt-sh/verdikt/issues/515)) ([edab7f0](https://github.com/verdikt-sh/verdikt/commit/edab7f09cc1022e732436ba4185d63a63eb99379))
* **flow:** fix the last papercuts of the flow screens ([#577](https://github.com/verdikt-sh/verdikt/issues/577)) ([d62bc89](https://github.com/verdikt-sh/verdikt/commit/d62bc890c96e00d7d4d8e37073f8d6fc1e427d3a))
* **flow:** Keep always lists the artifacts of the variants set aside ([#516](https://github.com/verdikt-sh/verdikt/issues/516)) ([e62cbb2](https://github.com/verdikt-sh/verdikt/commit/e62cbb2a362a7cdddd74b13d62038f177cbe167f))
* **flow:** New flow and Change this flow start as many tasks as asked in one repo ([#496](https://github.com/verdikt-sh/verdikt/issues/496)) ([8b8b66a](https://github.com/verdikt-sh/verdikt/commit/8b8b66a5d40eaf13a7d914f598453a9edfe73131))
* **flow:** Retry is refused on a step that ended well before a pause ([#543](https://github.com/verdikt-sh/verdikt/issues/543)) ([9c7da68](https://github.com/verdikt-sh/verdikt/commit/9c7da684661402f33639d831d65c9d2da160d636))
* **flow:** Retry stays refused while git sets the lanes of a paused run aside ([#566](https://github.com/verdikt-sh/verdikt/issues/566)) ([55a482d](https://github.com/verdikt-sh/verdikt/commit/55a482da1d011a7453e3c87e856cbad5c6c09202))
* **flow:** run again when only the label changed, and ask again for the secret inputs ([#661](https://github.com/verdikt-sh/verdikt/issues/661)) ([5b11cbc](https://github.com/verdikt-sh/verdikt/commit/5b11cbc9745fc3cf9a9132f99abd0c64b60dbbea))
* **flow:** say what each step of a run waits for, took and ran in ([#508](https://github.com/verdikt-sh/verdikt/issues/508)) ([11a4e33](https://github.com/verdikt-sh/verdikt/commit/11a4e333e85273a8c676bf2d94fc8fa3b4faab7e))
* **flows:** keep secret values out of storage and run approved content ([#510](https://github.com/verdikt-sh/verdikt/issues/510)) ([e34816f](https://github.com/verdikt-sh/verdikt/commit/e34816ff8dad841472b677b8aa3ed5ad0a9d4260))
* **flow:** Skip is refused on a merge step whose conflict is not resolved ([#544](https://github.com/verdikt-sh/verdikt/issues/544)) ([060233a](https://github.com/verdikt-sh/verdikt/commit/060233a61e18a68a7c1eb15e2d3a55127c4646bc))
* **flow:** Stop leaves no session on, and Retry waits for a failed variant to be set aside ([#541](https://github.com/verdikt-sh/verdikt/issues/541)) ([41570a0](https://github.com/verdikt-sh/verdikt/commit/41570a01dd01d1c510f5e4978bd40b7bf390ab2c))
* **flow:** the flow pages say where a flow is written, run and changed ([#503](https://github.com/verdikt-sh/verdikt/issues/503)) ([595c6e6](https://github.com/verdikt-sh/verdikt/commit/595c6e6b8726b375e9ecac3057bf70e317d06476))
* **flow:** the launch form checks every value before Launch and starts one run ([#493](https://github.com/verdikt-sh/verdikt/issues/493)) ([84f8cb5](https://github.com/verdikt-sh/verdikt/commit/84f8cb5f6c4d7be631c4c7156654fddcd0ce0191))
* **flow:** the page follows the flow, and a run ends even after a quit ([#572](https://github.com/verdikt-sh/verdikt/issues/572)) ([68276d2](https://github.com/verdikt-sh/verdikt/commit/68276d24c0ddb94a0213c124d3dc4b2d60c0166f))
* **flow:** the step-done marker counts only outside code ([#524](https://github.com/verdikt-sh/verdikt/issues/524)) ([c8b46d3](https://github.com/verdikt-sh/verdikt/commit/c8b46d329991fef26bcba81b95ffc08108213294))
* **friction:** the sentence of an agent is masked before it is kept ([#656](https://github.com/verdikt-sh/verdikt/issues/656)) ([d429f6d](https://github.com/verdikt-sh/verdikt/commit/d429f6ddbe742b5fc01f8d3921b3ae5c9955d9d5))
* **labels:** a key typed at once no longer replaces the label's name ([#673](https://github.com/verdikt-sh/verdikt/issues/673)) ([4b3de0f](https://github.com/verdikt-sh/verdikt/commit/4b3de0f6d9c8ed329829ec31c71672dae6c90cf4))
* **load:** the load leaves out what stopped, and the server copies blobs safely ([#527](https://github.com/verdikt-sh/verdikt/issues/527)) ([3e51fbd](https://github.com/verdikt-sh/verdikt/commit/3e51fbd8cae0a4445afb041a1b2c5f42c46c5098))
* **logging:** the logs hide the secrets and addresses they still let through ([#523](https://github.com/verdikt-sh/verdikt/issues/523)) ([eeaa01d](https://github.com/verdikt-sh/verdikt/commit/eeaa01d00d32ebed4218e763232a7a37b7b51497))
* **notification:** a comment already announced is never announced again ([#545](https://github.com/verdikt-sh/verdikt/issues/545)) ([cdd1f57](https://github.com/verdikt-sh/verdikt/commit/cdd1f57a9401ef80af873840f603b9a585a5f19c))
* **notification:** a flow's notices have a switch, name the variant and clear once answered ([#495](https://github.com/verdikt-sh/verdikt/issues/495)) ([3ace511](https://github.com/verdikt-sh/verdikt/commit/3ace511e8544c0df5079d392d58989a18eef9d3e))
* **process:** stop what a teardown leaves when the process table cannot be read ([#586](https://github.com/verdikt-sh/verdikt/issues/586)) ([8fa4491](https://github.com/verdikt-sh/verdikt/commit/8fa449165f44c1c89e474db8f1778b45bb76a6ad))
* **process:** turning a task off stops every program it started ([#528](https://github.com/verdikt-sh/verdikt/issues/528)) ([c0b8b6f](https://github.com/verdikt-sh/verdikt/commit/c0b8b6fa53ab69eec4e8d2b2bedf0eadb07abc71))
* **pty:** a sleep of the machine no longer counts as the pty process's silence ([#362](https://github.com/verdikt-sh/verdikt/issues/362)) ([fe7986f](https://github.com/verdikt-sh/verdikt/commit/fe7986f8e274e585446849dde4070239025064c4))
* **reader:** an HTML page keeps its place behind another tab with a mouse ([#671](https://github.com/verdikt-sh/verdikt/issues/671)) ([38c92d1](https://github.com/verdikt-sh/verdikt/commit/38c92d15adb8716483153caacfc3a714c844eeb7))
* **reader:** an HTML page never loses its place when its tab is hidden ([#672](https://github.com/verdikt-sh/verdikt/issues/672)) ([4eace23](https://github.com/verdikt-sh/verdikt/commit/4eace23bb286d2e73fea86b9a4b70be80b8d7b65))
* **server:** a new password reset link revokes the older ones ([#548](https://github.com/verdikt-sh/verdikt/issues/548)) ([0e200ea](https://github.com/verdikt-sh/verdikt/commit/0e200ead7c88d79531150eb264c684147bc0256a))
* **server:** a proxy's not found reads as unreachable, and a refused rpc call logs as a warning ([#363](https://github.com/verdikt-sh/verdikt/issues/363)) ([db499e6](https://github.com/verdikt-sh/verdikt/commit/db499e6006355cf879dab8df3569a15facb3fa78))
* **server:** an organisation keeps one member on a Mac ([#360](https://github.com/verdikt-sh/verdikt/issues/360)) ([7e08350](https://github.com/verdikt-sh/verdikt/commit/7e083504eaaf1fb04929c5f7c0fbf64e62abbd79))
* **server:** harden request handling and release build ([#501](https://github.com/verdikt-sh/verdikt/issues/501)) ([1bc4699](https://github.com/verdikt-sh/verdikt/commit/1bc469945d4e8c8e22ee6b299f54f257c85c1ef7))
* **session:** Resume asked while the former Claude still ends starts a new one ([#595](https://github.com/verdikt-sh/verdikt/issues/595)) ([96e2bd2](https://github.com/verdikt-sh/verdikt/commit/96e2bd2fbea536a80fb5c3cd4426859f451bd4d1))
* **session:** the late end of an old Claude leaves the new session alone ([#529](https://github.com/verdikt-sh/verdikt/issues/529)) ([9052bab](https://github.com/verdikt-sh/verdikt/commit/9052bab8d4558ff21434a1df98c39c2986113a72))
* **sync:** a change refused as another member's is told in one warning and logged as an error ([#344](https://github.com/verdikt-sh/verdikt/issues/344)) ([9e2f4b3](https://github.com/verdikt-sh/verdikt/commit/9e2f4b3f3181d4b7edad250f05a201ac156aa9fe))
* **sync:** a device restored from a backup loses no write ([#542](https://github.com/verdikt-sh/verdikt/issues/542)) ([393f00e](https://github.com/verdikt-sh/verdikt/commit/393f00e0ae48cc4dbeb7ce2dd58e28f1c9ab318a))
* **sync:** no write is lost or kept under an organisation that was left ([#530](https://github.com/verdikt-sh/verdikt/issues/530)) ([bc51fe4](https://github.com/verdikt-sh/verdikt/commit/bc51fe4f22522a1da7acff80319a0907b3fd5279))
* **sync:** one change that does not go no longer stops the sync ([#662](https://github.com/verdikt-sh/verdikt/issues/662)) ([281cc7e](https://github.com/verdikt-sh/verdikt/commit/281cc7ed5f56d4c3501cf19aba210f432408cb14))
* **sync:** send the lost work again to a server restored from a backup ([#663](https://github.com/verdikt-sh/verdikt/issues/663)) ([9cb956f](https://github.com/verdikt-sh/verdikt/commit/9cb956f8d6d934aebf612cc08867ec4200cb6d44))
* **sync:** the outbox sends only the writes of the member signed in ([#342](https://github.com/verdikt-sh/verdikt/issues/342)) ([57a5546](https://github.com/verdikt-sh/verdikt/commit/57a55467de6b58afcd4f23c14118c14ac22852bc))
* **sync:** the sync status follows the organisation shown ([#597](https://github.com/verdikt-sh/verdikt/issues/597)) ([b85af1b](https://github.com/verdikt-sh/verdikt/commit/b85af1bde6d3defe3250aea53aeef6fc2ccc5780))
* **task:** thousands of tasks are saved and their runs read past the limits ([#564](https://github.com/verdikt-sh/verdikt/issues/564)) ([7cbe5fd](https://github.com/verdikt-sh/verdikt/commit/7cbe5fd599c4afaf2e7586e0097d22fc798a3322))
* **tool:** run at once with the values of an earlier run, and repair five end-to-end tests ([#665](https://github.com/verdikt-sh/verdikt/issues/665)) ([8966589](https://github.com/verdikt-sh/verdikt/commit/8966589cf84b6c6bcace146a08ff2cd608c360f5))
* **web:** the command menu opens without asking the host anything ([#599](https://github.com/verdikt-sh/verdikt/issues/599)) ([ec48530](https://github.com/verdikt-sh/verdikt/commit/ec4853025f6b5192602c860459af00c77a334278))


### Performance Improvements

* **board:** scrolling stays smooth with activity lines on the cards ([#559](https://github.com/verdikt-sh/verdikt/issues/559)) ([821812f](https://github.com/verdikt-sh/verdikt/commit/821812f8e4c55b462e9f536e3c4c10f0a20ea4ef))
* **core:** a set is read in one call instead of one per item ([#561](https://github.com/verdikt-sh/verdikt/issues/561)) ([eb7bb5d](https://github.com/verdikt-sh/verdikt/commit/eb7bb5de185374ca66f48c5b0db5de29c6420939))
* **host:** a start with many tasks serves the window at once ([#568](https://github.com/verdikt-sh/verdikt/issues/568)) ([0e81ffd](https://github.com/verdikt-sh/verdikt/commit/0e81ffdd503e4b49910f18432d7cd0228fe5be45))
* **host:** the start reads all the tasks in a few queries ([#560](https://github.com/verdikt-sh/verdikt/issues/560)) ([ff198e6](https://github.com/verdikt-sh/verdikt/commit/ff198e664aa2e3ebc81ecab31d50d3c2acf2d26a))
* **web:** a slow action holds nothing else back, and long lists mount only what shows ([#562](https://github.com/verdikt-sh/verdikt/issues/562)) ([0d56c0a](https://github.com/verdikt-sh/verdikt/commit/0d56c0af498e782a3b34d8fe06548fa27a137c8a))
* **web:** load a fifth less JavaScript before the first screen ([#557](https://github.com/verdikt-sh/verdikt/issues/557)) ([4f6ced7](https://github.com/verdikt-sh/verdikt/commit/4f6ced72f0c7544e22eb5b293cbe0f6382138669))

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
