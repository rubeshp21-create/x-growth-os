package os.xgrowth.app;

import java.util.concurrent.atomic.AtomicBoolean;

final class DownloadCancellation {
    private final AtomicBoolean requested = new AtomicBoolean(false);

    boolean request() { return requested.compareAndSet(false, true); }
    boolean isRequested() { return requested.get(); }

    void throwIfRequested() {
        if (isRequested()) throw new DownloadCancelledException();
    }

    static final class DownloadCancelledException extends RuntimeException {
        private static final long serialVersionUID = 1L;
    }
}
