# Private Floating Chat Window

A SillyTavern extension that creates private, temporary chat sessions in a floating window. Perfect for having side conversations with NPC characters or specific characters without affecting your main chat.

English | [简体中文](README_CN.md)

## 🌟 Features

- **Floating Chat Window**: Opens a draggable, resizable floating window for private conversations
- **Multiple Trigger Methods**: 
  - Slash command: `/private_chat name=character` or `/pc name`
  - Regex trigger in chat messages (configurable)
- **Persistent Chat History**: Automatically saves and loads conversation history from character's world book
- **Smart Summarization**: Generate summaries of private conversations with customizable prompts
- **Post-Summary Actions**: Execute slash commands after summary generation (e.g., save to character's intel entries)
- **Minimizable Window**: Minimize the window to a small icon with new message notifications
- **Visual Notifications**: Blinking icon when new messages arrive while minimized
- **Markdown Support**: Full markdown rendering in messages
- **Message Management**: Edit, delete, and regenerate messages
- **Auto-save**: Conversation history is automatically saved to the character's world book
- **Response Delay**: Configurable delay before character responses for more natural conversation flow

## 📋 Requirements

- SillyTavern (latest version recommended)
- Character World Books for persistent storage
- Slash commands enabled

## 🔧 Installation

1. Copy the entire `private-floating-chat-window` folder to your SillyTavern extensions directory:
   ```
   SillyTavern/public/scripts/extensions/third-party/
   ```

2. Restart SillyTavern or reload the page

3. The extension will automatically load and appear in the Extensions settings panel

## 💡 Usage

### Starting a Private Chat

**Method 1: Slash Command**
```
/private_chat name=Alice
```
or use the short form:
```
/pc Alice
```

**Method 2: Regex Trigger**
Type in your main chat:
```
[private_chat:Alice]
```
The extension will automatically detect this pattern and open a private chat window.

### Chat Window Controls

- **Drag**: Click and drag the header to move the window
- **Minimize**: Click the minimize button to collapse to a small icon
- **Send**: Press Enter to send a message (Shift+Enter for new line)
- **Regenerate**: Click the regenerate button to regenerate the last AI response
- **Save Intels**: Generate a summary and execute post-summary commands
- **Clear**: Clear the conversation history
- **Close**: Close the window (history is saved automatically)

### Notification System

When the window is minimized:
- A blinking icon appears when new messages arrive
- Click the icon to restore the window
- Notification stops when window is restored

## ⚙️ Configuration

Navigate to **Extensions** → **[Muffin] Private Floating Chat Window** to configure:

### Triggers
- **Regex Trigger**: Pattern to detect private chat requests in messages
  - Default: `\[private_chat:(\w+)\]`
  - First capture group should be the character name
- **Available Characters**: Comma-separated list of characters for autocomplete
  - Leave empty to allow all characters

### Behavior
- **Response Delay**: Milliseconds to wait before character starts typing
  - Default: 1500ms
  - Range: 0-10000ms

### Summarization
- **Summary Prompt**: Template for generating conversation summaries
  - Placeholders: `{{chat_log}}`, `{{username}}`, `{{charname}}`
  - Used when clicking "Save intels" button
  
- **Post-Summary Command**: Slash commands to execute after summary generation
  - Placeholders: `{{summary}}`, `{{charname}}`, `{{char}}`, `{{username}}`
  - Example: Save summary to character's intel entry in world book

## 🗂️ Data Storage

Chat histories are stored in the character's world book with:
- **Field**: `content`
- **Key**: `{character_name}-chathistory`
- **Format**: Base64 encoded JSON (automatically handled)

The extension supports both:
- New format: Base64 encoded (prevents special character issues)
- Legacy format: Plain JSON (for backward compatibility)

## 🎯 Use Cases

1. **NPC Conversations**: Have private talks with NPCs without cluttering main chat
2. **Information Gathering**: Collect intel from characters and save to main character's knowledge
3. **Side Plots**: Manage parallel storylines with different characters
4. **Character Development**: Explore character relationships privately
5. **Secret Exchanges**: Handle confidential conversations separately

## 🔍 Technical Details

- **Extension Name**: `private-floating-chat-window`
- **Version**: 1.0.0
- **Author**: kris
- **Type**: UI Extension with Slash Commands

### Architecture
- **index.js**: Main extension logic, window management, chat handling
- **chat-history-codec.js**: Encoding/decoding for persistent storage
- **private_chat_window.html**: Floating window template
- **settings.html**: Extension settings UI
- **style.css**: Window and UI styling

### Key Components
- Draggable floating window with position memory
- Message history with edit/delete/regenerate
- Markdown rendering with XSS protection
- Automatic save/load from world book
- Slash command integration

## 🐛 Troubleshooting

### Chat history not loading
- Ensure the character has a world book attached
- Check browser console for error messages
- Verify the character name matches exactly

### Window not appearing
- Check if extension is enabled in settings
- Verify character name is correct
- Look for `[private-floating-chat-window]` logs in console

### Summary not saving
- Verify post-summary command syntax
- Check if world book entry exists
- Ensure character has proper permissions

### Window position issues
- The window position is reset on page reload
- Use browser zoom level 100% for best results
- On mobile devices, window auto-adjusts to full width

## 📝 Changelog

### Version 1.0.0
- Initial release
- Floating chat window with drag functionality
- Persistent chat history via world book
- Summarization with post-processing commands
- Message edit/delete/regenerate
- Minimize with notification system
- Markdown rendering support
- Base64 encoding for chat history
- Mobile responsive design

## 🤝 Contributing

Contributions are welcome! Feel free to:
- Report bugs
- Suggest new features
- Submit pull requests
- Improve documentation

## 📄 License

This project is licensed under the MIT License - see the [LICENSE](LICENSE) file for details.

## 👤 Author

**kris**

## 🙏 Acknowledgments

- SillyTavern development team for the extensible architecture
- The SillyTavern community for feedback and testing
- Contributors to showdown.js and DOMPurify for markdown and sanitization

## 💡 Tips

- Use the summary feature to capture important information from NPC conversations
- Customize the summary prompt to match your storytelling style
- Set up post-summary commands to automatically update your character's knowledge base
- Use different characters for different types of information gathering
- The floating window remembers its position during the session

---

**Note**: This is a third-party extension and is not officially maintained by the SillyTavern team.
