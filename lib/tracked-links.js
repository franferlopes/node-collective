// Every place on the internet where we put a tagged link to the site.
// /admin/stats lists these even before anyone has clicked. Tags must match [a-z0-9._-].
const link = (tag, where, what, path) => ({ tag, where, what, url: `https://www.nodeengineering.club${path}?from=${tag}` });

module.exports = [
  link('instagram-bio', 'Instagram', 'Link in the profile', '/'),
  link('instagram-story', 'Instagram', 'Link sticker in stories', '/'),
  link('instagram-asket', 'Instagram', 'Post or story about ASKET', '/asket'),
  link('linkedin-page', 'LinkedIn', 'Website button on the NODE page', '/'),
  link('linkedin-namibia', 'LinkedIn', 'Post "Namibia 2026: mission complete", read the mission', '/missions/namibia-2026'),
  link('linkedin-namibia-sonar', 'LinkedIn', 'Same post, explore the live demo', '/missions/namibia-2026/sonar/'),
  link('linkedin-asket', 'LinkedIn', 'Post about ASKET', '/asket'),
  link('email-node', 'Email', 'Signature, NODE account', '/'),
  link('email-francisco', 'Email', "Signature, Francisco's account", '/'),
  link('github', 'GitHub', 'Website on the NODE profile', '/'),
];
