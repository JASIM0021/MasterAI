let adRequestsAllowed = false;

export const setAdRequestsAllowed = allowed => {
  adRequestsAllowed = Boolean(allowed);
};

export const canRequestAds = () => adRequestsAllowed;
