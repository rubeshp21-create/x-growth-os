package os.xgrowth.app;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public final class DownloadCancellationTest {
    @Test
    public void cancellationIsObservableAndStopsSubsequentReadSteps() {
        DownloadCancellation cancellation = new DownloadCancellation();
        assertFalse(cancellation.isRequested());
        assertTrue(cancellation.request());
        assertFalse(cancellation.request());
        try {
            cancellation.throwIfRequested();
        } catch (DownloadCancellation.DownloadCancelledException expected) {
            return;
        }
        throw new AssertionError("cancelled download was allowed to continue");
    }
}
