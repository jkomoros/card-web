//An exit the person explicitly asked for, which card-web-app's beforeunload
//guard should not question.
//
//The guard's "wait for pending changes to finish" reason is read partly from
//durable save records in localStorage, which every tab shares. So a tab that
//is not doing the saving (the usual /connect tab, opened while Compendium is
//open elsewhere) is still guarded by another tab's saves. Those records are
//durable: nothing is lost when this tab leaves. On DEV, the export tool's
//login found the cost: Allow's form POST to the tool raised "Leave site?",
//and declining it cancelled the POST, so the tool never heard back.
//
//Only connect-view marks an exit, and only for its own answer to the tool.
//The guard still holds for an open editor, which no exit overrides.

let intended = false;

export const markIntendedExit = () => {
	intended = true;
};

//For when the navigation evidently did not happen, so the guard should hold
//again for whatever the person does next.
export const clearIntendedExit = () => {
	intended = false;
};

//ONE-SHOT: the guard consumes it on the first beforeunload, whether or not
//it would have prompted. A flag that outlived its navigation silently
//disarmed the guard for the rest of the tab: the adversarial review left it
//set by navigating inside the app before the POST went, and by a
//back/forward-cache restore of the page after it went.
export const takeIntendedExit = () => {
	const was = intended;
	intended = false;
	return was;
};

//A read that does not consume, for connect-view's tests.
export const exitIsIntended = () => intended;
