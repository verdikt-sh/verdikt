# App storage

Says what the app itself keeps on this device. `AppStorageService` registers the **Device kinds** that belong to no other module, from two lists it holds: `DATA_PATH_USES` says which kind each **Data path** counts in, `APP_TABLES` why a table of the database is no **Kept table**. A spec of the host reads the live database and fails on a table neither a module nor `APP_TABLES` names (ADR-0351).

## Language

**App cache**:
What the app rebuilds by itself once it is gone, such as its compiled code and the caches of its pages.
_Avoid_: temporary files, junk

**App file**:
What the app keeps to run, in its data folder: its database, its settings and what the browser of its pages writes, its caches apart. All of them are listed as one line, which nothing removes.
_Avoid_: internal file, system file

**Page cache**:
An **App cache** the browser of the app's pages writes: their files, their compiled code or their graphics. Only the process that shows the pages clears it, and the folder it leaves behind is empty, not gone.
_Avoid_: browser data, site data

**Cache held open**:
The part of the **Page caches** nothing can clear while the app runs. It is counted and listed apart, and no removal offers it.
_Avoid_: locked file, busy cache
