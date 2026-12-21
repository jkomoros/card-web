// Shared collection name constants used in both web app and cloud functions

export const CARDS_COLLECTION = 'cards';
export const CARD_UPDATES_COLLECTION = 'updates';
export const SECTION_UPDATES_COLLECTION = 'updates';
export const SECTIONS_COLLECTION = 'sections';
export const TAGS_COLLECTION = 'tags';
export const TAG_UPDATES_COLLECTION = 'updates';
export const MAINTENANCE_COLLECTION = 'maintenance_tasks';
export const AUTHORS_COLLECTION = 'authors';
export const THREADS_COLLECTION = 'threads';
export const MESSAGES_COLLECTION = 'messages';
export const STARS_COLLECTION = 'stars';
export const READS_COLLECTION = 'reads';
//The user of this is actually clsoer to "userInfos", but that sounded weird.
//This is a cache of information related to users, like whether htey're
//anonymous, and when they were last seen. We never use it on the client, just
//report up so the info exists on the server.
export const USERS_COLLECTION = 'users';
export const READING_LISTS_COLLECTION = 'reading_lists';
export const READING_LISTS_UPDATES_COLLECTION = 'updates';
export const PERMISSIONS_COLLECTION = 'permissions';
export const TWEETS_COLLECTION = 'tweets';
export const CHATS_COLLECTION = 'chats';
export const CHAT_MESSAGES_COLLECTION = 'chat_messages';//Deletion tombstones for the watermark delta sync (see
//docs/corpus-sync-design.md): one doc per deleted card, written atomically
//with the delete, pruned by admins after ~90 days.
export const TOMBSTONES_COLLECTION = 'tombstones';
//users/{uid}/card_creations/{intentID}: one receipt per committed card-create
//intent, written in the same batch as the card, create-only under the Rules.
//It is how a replay tells "never created" from "created, then deleted" (#775;
//see the card-create executor in src/actions/data.ts).
export const CARD_CREATION_RECEIPTS_COLLECTION = 'card_creations';
