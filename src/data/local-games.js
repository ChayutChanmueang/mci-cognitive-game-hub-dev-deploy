// Games that exist in code but have no `game_list_data` row yet.
//
// They are listed only in the Test Game Hub (#/test-game-hub) so they can be played before
// being registered in the database. Their gid is a placeholder: launches from the Test Game Hub
// never create a user_game_history row, so no score or replay log is written for them.
//
// An entry is hidden automatically once a database row with the same `name` (slug) exists, and
// the database row and gid are used instead. Entries are kept on purpose: a new game can be added
// here first and stays playable on any machine whose database doesn't have its row yet.

export const LOCAL_GAME_GID_PREFIX = "LOCAL-";

export const LOCAL_GAMES = Object.freeze([
    Object.freeze({
        gid: `${LOCAL_GAME_GID_PREFIX}missing-item`,
        name: "missing-item",
        th_name: "อะไรหายไป",
        mci_group: "Memory",
        max_score: null,
        created_at: null,
    }),
    Object.freeze({
        gid: `${LOCAL_GAME_GID_PREFIX}pill-cabinet`,
        name: "pill-cabinet",
        th_name: "จัดตู้ยา",
        mci_group: "Visuospatial",
        max_score: null,
        created_at: null,
    }),
]);

export function getLocalGameByGid(gid) {
    const parsedGid = String(gid || "").trim();
    return LOCAL_GAMES.find((game) => game.gid === parsedGid) || null;
}

export function getLocalGamesByMciGroup(mciGroup) {
    const parsedGroup = String(mciGroup || "").trim();
    return LOCAL_GAMES.filter((game) => game.mci_group === parsedGroup);
}
