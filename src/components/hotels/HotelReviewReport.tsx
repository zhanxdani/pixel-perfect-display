import { useState } from "react";
import { ReviewReportButton, ReviewReportDialog } from "@/components/reviews/ReviewReport";
import { useT } from "@/i18n";
import { hotelErrorMessage } from "@/lib/hotelCabinet";
import { reportHotelReview } from "@/lib/hotels";

/**
 * «Пожаловаться» by a review of a property (docs/hotels.md): on its page for a
 * signed-in visitor, in the cabinet for the owner. The team decides in
 * /admin/hotels.
 */
export function HotelReviewReport({ reviewId }: { reviewId: string }) {
  const t = useT().hotels.report;
  const [open, setOpen] = useState(false);
  const [sent, setSent] = useState(false);
  return (
    <>
      <ReviewReportButton texts={t} reported={sent} onClick={() => setOpen(true)} />
      <ReviewReportDialog
        texts={t}
        reviewId={open ? reviewId : null}
        send={reportHotelReview}
        errorMessage={hotelErrorMessage}
        onClose={() => setOpen(false)}
        onSent={() => setSent(true)}
      />
    </>
  );
}
