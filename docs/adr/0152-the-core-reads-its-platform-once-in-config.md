---
status: accepted
---

# 0152 — The core reads its platform once, in config

Once the host runs on Linux as well as macOS, the core does a few things differently on each: the last-resort shell, whether `/usr/bin/git` is a shim that needs the developer tools, whether the device and account names have a macOS command to read them. Each place read `process.platform` and tested it against one value, `"darwin"` here and `"linux"` there, so on a third platform some places took the macOS branch and others the Linux one, and the host started half one and half the other instead of saying it does not run there. Adding a platform meant finding every such test by searching, with nothing to say which one was missed, and an adapter that read the platform itself could only be tested on the machine whose platform it was.

**`CoreConfigService.getHostPlatform()` is the one reader.** It answers a `HostPlatform`, `"darwin"` or `"linux"`, the names Node and the rest of the repo already use, and throws, naming the platform, on any other. Only the host's adapters ask for it, so the server, which runs none of them, never does. `verdikt-core/reads-the-platform-only-in-config` refuses `process.platform`, its destructuring and `os.platform` anywhere else in `packages/core`; a spec may read it to run only where a real adapter works.

**What differs is a `Record<HostPlatform, …>`.** A module's factory passes the platform, or the one value it picks, to what needs it: the shell environment's last-resort shell, git's need for the developer tools, the device name's and the account name's macOS commands, the system adapter's report. A table over `HostPlatform` lists every platform, so adding one to the type fails to compile until each table has its entry, and a test hands any platform to an adapter on any machine.

This sharpens ADR-0134, whose device and account names now skip their macOS command by the platform config reads.

Rejected: keeping each check where it was, which leaves an unsupported platform half working and a new one to be found by search; reading the platform as a setting from the environment, which a launch could get wrong and nothing ever needs to override; and splitting each adapter into a macOS and a Linux one, which doubles the adapters for a difference of one command.
