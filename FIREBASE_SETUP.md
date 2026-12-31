# Firebase setup for live rooms

The GitHub Pages app uses Firebase Authentication and Cloud Firestore. Live
rooms require students to sign in anonymously so room updates can be restricted
to the room host and the individual participant.

Open the project in the [Firebase Console](https://console.firebase.google.com/).

## Enable anonymous sign-in

1. Open the Firebase project used by `public/firebase-config.js`.
2. Go to **Authentication → Sign-in method**.
3. Enable **Anonymous** and save.

Teacher accounts continue to use the existing email/password provider.

## Publish Firestore rules

The current rules are in `firestore.rules`. Publish them from the Firebase
Console under **Firestore Database → Rules**, or from the repository root with:

```sh
firebase deploy --only firestore:rules
```

The room rules allow a student to read a room by its code, create and update
their own participant record, and submit only an answer for the question that
the host currently has open. Only the authenticated host can advance or end a
room and read its participant and response lists.

After enabling anonymous sign-in and publishing the rules, open the GitHub Pages
site, create a room from a quiz in the teacher dashboard, and share the six-digit
code or generated room link with students.
