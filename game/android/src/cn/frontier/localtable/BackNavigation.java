package cn.frontier.localtable;

/** The page owns dialogs and game navigation. Only two consecutive,
 * unhandled presses on the local menu can send the app to the background. */
final class BackNavigation {
    enum Action { HANDLED, HOME, PROMPT, BACKGROUND }
    private long first = -1;

    void reset() { first = -1; }

    Action next(boolean handled, boolean local, long now) {
        if (handled || !local) {
            reset();
            return handled ? Action.HANDLED : Action.HOME;
        }
        if (first >= 0 && now - first < 2000) {
            reset();
            return Action.BACKGROUND;
        }
        first = now;
        return Action.PROMPT;
    }
}
