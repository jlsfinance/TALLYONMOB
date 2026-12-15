// Only include text and attribution cleared for public display. Keep source messages,
// private contact information and permission records out of the client bundle.
type PublicEntry = { id: string; byline?: string };
type CustomerReview = PublicEntry & { rating: 1 | 2 | 3 | 4 | 5; quote: string };
type CustomerStory = PublicEntry & { title: string; before: string; workflow: string; result: string };

export const publishedReviews: CustomerReview[] = [];
export const publishedStories: CustomerStory[] = [];
