export const getImageUrl = (image: string) => {
  return image.replace(
    'http://localhost:8010/',
    process.env.MEDUSA_BACKEND_URL || ''
  );
};
