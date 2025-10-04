import { characters, chat, name1, user_avatar, eventSource, event_types, generateQuietPrompt, saveSettingsDebounced, sendSystemMessage, getThumbnailUrl, getUserAvatar, getCharacterCardFields, default_avatar, this_chid, name2 } from '../../../../script.js';
import { extension_settings, renderExtensionTemplateAsync } from '../../../extensions.js';
import { findChar, getCharIndex } from '../../../utils.js';
import { SlashCommandParser } from '../../../slash-commands/SlashCommandParser.js';
import { SlashCommand } from '../../../slash-commands/SlashCommand.js';
import { ARGUMENT_TYPE, SlashCommandArgument } from '../../../slash-commands/SlashCommandArgument.js';
import { SlashCommandEnumValue, enumTypes } from '../../../slash-commands/SlashCommandEnumValue.js';
import { enumIcons } from '../../../slash-commands/SlashCommandCommonEnumsProvider.js';
import { executeSlashCommandsWithOptions } from '../../../slash-commands.js';
import { DOMPurify, showdown } from '../../../../lib.js';
import { t } from '../../../i18n.js';

// Extension name
const extensionName = 'private-floating-chat-window';

// Temporary position and size storage (only during window session)
let tempWindowPosition = null;
let tempIconPosition = null;
let tempWindowSize = null;

// New message notification system
let hasNewMessage = false; // Flag to track if there's a new message
let notificationInterval = null; // Interval for the blinking effect

// Default settings
const defaultSettings = {
    enabled: true, // Enable/disable the extension
    regex_trigger: '\\[private_chat:(\\w+)\\]',
    summary_prompt: '以{{username}}的第一人称视角来提炼这段与{{charname}}对话中最有价值的信息:\n---\n{{chat_log}}',
    available_characters: '', // Comma-separated list of available characters for autocomplete
    post_summary_command: '/setvar key=summary {{summary}} || /getchatbook  | /setvar key=bookname | /findentry file={{getvar::bookname}} field=comment Npc-intels | /setvar key=uid  | /getentryfield file={{getvar::bookname}} uid={{getvar::uid}} field=content | /setvar key=oldcontent | /setentryfield file={{getvar::bookname}} uid={{getvar::uid}} field=content {{getvar::oldcontent}}[{{date}}-{{time}} - 来自{{charname}}的情报]: {{getvar::summary}}{{newline}}', // Slash command to execute after summary generation
    response_delay: 1500, // Delay in milliseconds before character starts responding
};

// Fixed window and icon positions and sizes (not user-configurable)
const FIXED_WINDOW_CONFIG = {
    popup_width: 'var(--sheldWidth)',
    popup_width_mobile: '100dvw',
    popup_height: 'calc(100dvh - var(--topBarBlockSize) - 50px)',
    window_position: { left: '20px', top: 'calc(var(--topBarBlockSize) + 20px)' },
    minimized_icon_position: { left: '20px', top: 'calc(var(--topBarBlockSize) + 20px)' },
    minimized_icon_position_mobile: { left: '15px', top: 'calc(var(--topBarBlockSize) + 15px)' },
};

/**
 * Get avatar URL for character or NPC
 * @param {Object} character - Character object
 * @param {boolean} isNPC - Whether this is an NPC without character card
 * @returns {string} Avatar URL
 */
function getCharacterAvatar(character, isNPC = false) {
    if (isNPC || !character.avatar) {
        return default_avatar;
    }
    return getThumbnailUrl('avatar', character.avatar);
}

/**
 * Convert markdown text to HTML with sanitization
 * @param {string} text - Raw text that may contain markdown
 * @returns {string} HTML string
 */
function renderMarkdown(text) {
    if (!text) return '';

    try {
        // Create showdown converter with common options
        const converter = new showdown.Converter({
            strikethrough: true,
            tables: true,
            tasklists: true,
            ghCodeBlocks: true,
            ghMentions: true,
            smartIndentationFix: true,
            simpleLineBreaks: true,
            requireSpaceBeforeHeadingText: true,
            openLinksInNewWindow: true,
        });

        // Convert markdown to HTML
        const html = converter.makeHtml(text);

        // Sanitize the HTML to prevent XSS
        return DOMPurify.sanitize(html);
    } catch (error) {
        console.error(`${extensionName}: Error rendering markdown:`, error);
        // Fallback to simple line break replacement
        return text.replace(/\n/g, '<br>');
    }
}

/**
 * Lock or unlock input controls
 * @param {HTMLElement} input - Input element
 * @param {HTMLElement} sendButton - Send button element
 * @param {HTMLElement} regenerateButton - Regenerate button element
 * @param {HTMLElement} saveButton - Save button element
 * @param {HTMLElement} clearButton - Clear button element
 * @param {boolean} locked - Whether to lock (true) or unlock (false)
 */
function setInputLocked(input, sendButton, regenerateButton, saveButton, clearButton, locked) {
    if (input) {
        /** @type {HTMLTextAreaElement} */ (input).disabled = locked;
        input.style.opacity = locked ? '0.5' : '1';
        if (locked) {
            /** @type {HTMLTextAreaElement} */ (input).placeholder = t`Processing...`;
        } else {
            /** @type {HTMLTextAreaElement} */ (input).placeholder = t`Type your message... (Enter to send, Shift+Enter for new line)`;
        }
    }
    if (sendButton) {
        /** @type {HTMLButtonElement} */ (sendButton).disabled = locked;
        sendButton.style.opacity = locked ? '0.5' : '1';
    }
    if (regenerateButton) {
        /** @type {HTMLButtonElement} */ (regenerateButton).disabled = locked;
        regenerateButton.style.opacity = locked ? '0.5' : '1';
    }
    if (saveButton) {
        /** @type {HTMLButtonElement} */ (saveButton).disabled = locked;
        saveButton.style.opacity = locked ? '0.5' : '1';
    }
    if (clearButton) {
        /** @type {HTMLButtonElement} */ (clearButton).disabled = locked;
        clearButton.style.opacity = locked ? '0.5' : '1';
    }
}

/**
 * Trigger new message notification for minimized window
 */
function triggerNewMessageNotification() {
    if (hasNewMessage) {
        return; // Already notifying
    }

    hasNewMessage = true;
    const minimizedIcon = document.querySelector('.private-chat-minimized-icon');

    if (!minimizedIcon) {
        return;
    }

    console.log(`${extensionName}: Starting new message notification`);

    // Add CSS class for notification styling
    minimizedIcon.classList.add('has-new-message');

    // Start blinking animation
    let opacity = 1;
    let decreasing = true;

    notificationInterval = setInterval(() => {
        if (decreasing) {
            opacity -= 0.1;
            if (opacity <= 0.3) {
                decreasing = false;
            }
        } else {
            opacity += 0.1;
            if (opacity >= 1) {
                decreasing = true;
            }
        }
        /** @type {HTMLElement} */ (minimizedIcon).style.opacity = opacity.toString();
    }, 150); // Smooth blinking every 150ms
}

/**
 * Clear new message notification
 */
function clearNewMessageNotification() {
    if (!hasNewMessage) {
        return;
    }

    hasNewMessage = false;
    const minimizedIcon = document.querySelector('.private-chat-minimized-icon');

    if (minimizedIcon) {
        minimizedIcon.classList.remove('has-new-message');
        /** @type {HTMLElement} */ (minimizedIcon).style.opacity = '1'; // Reset opacity
        console.log(`${extensionName}: Cleared new message notification`);
    }

    // Clear the blinking interval
    if (notificationInterval) {
        clearInterval(notificationInterval);
        notificationInterval = null;
    }
}

/**
 * Generate unique ID for messages
 * @returns {string} Unique message ID
 */
function generateMessageId() {
    return Date.now() + '-' + Math.random().toString(36).substr(2, 9);
}

/**
 * Ensure message has an ID (for backward compatibility)
 * @param {Object} message - Message object
 * @returns {Object} Message with guaranteed ID
 */
function ensureMessageId(message) {
    if (!message.id) {
        message.id = generateMessageId();
    }
    return message;
}

/**
 * Find message in tempChatHistory by ID
 * @param {Array} chatHistory - Chat history array
 * @param {string} messageId - Message ID to find
 * @returns {Object|null} Found message or null
 */
function findMessageById(chatHistory, messageId) {
    return chatHistory.find(msg => msg.id === messageId) || null;
}

/**
 * Remove message from tempChatHistory by ID
 * @param {Array} chatHistory - Chat history array
 * @param {string} messageId - Message ID to remove
 * @returns {boolean} Success status
 */
function removeMessageById(chatHistory, messageId) {
    const index = chatHistory.findIndex(msg => msg.id === messageId);
    if (index !== -1) {
        chatHistory.splice(index, 1);
        return true;
    }
    return false;
}

/**
 * Update message in tempChatHistory by ID
 * @param {Array} chatHistory - Chat history array
 * @param {string} messageId - Message ID to update
 * @param {Object} updates - Updates to apply
 * @returns {boolean} Success status
 */
function updateMessageById(chatHistory, messageId, updates) {
    const message = findMessageById(chatHistory, messageId);
    if (message) {
        Object.assign(message, updates);
        return true;
    }
    return false;
}

/**
 * Load chat history from character's world book
 * @param {string} charName - The name of the character
 * @returns {Promise<Array>} Array of message objects
 */
async function loadChatHistoryFromWorldBook(charName) {
    try {
        console.log(`${extensionName}: Loading chat history for character: ${charName}`);
        const loadCommand = `/tag-list name=${charName} | /setvar key=book | /findentry file={{pipe}} field=key ${charName}-chathistory | /getentryfield file={{getvar::book}} field=content`;
        console.log(`${extensionName}: Load command: ${loadCommand}`);

        const result = await executeSlashCommandsWithOptions(loadCommand);
        console.log(`${extensionName}: Load result:`, result);

        if (result && result.pipe && result.pipe.trim()) {
            try {
                // Use codec to decode chat history (supports both encoded and legacy formats)
                const chatHistory = /** @type {any} */ (window).ChatHistoryCodec.decodeChatHistory(result.pipe);
                console.log(`${extensionName}: Loaded ${chatHistory.length} messages from world book`);

                // Show success message to user only if there are messages
                if (chatHistory.length > 0) {
                    try {
                        await executeSlashCommandsWithOptions(`/echo 📖 已加载${chatHistory.length}条与${charName}的聊天记录`);
                    } catch (echoError) {
                        console.warn(`${extensionName}: Could not show load echo:`, echoError);
                    }
                }

                // Validate and return chat history
                const validatedHistory = /** @type {any} */ (window).ChatHistoryCodec.validateChatHistory(chatHistory);

                // Ensure all messages have IDs (for backward compatibility)
                validatedHistory.forEach(message => ensureMessageId(message));

                return validatedHistory;
            } catch (parseError) {
                console.error(`${extensionName}: Error decoding chat history:`, parseError);
                return [];
            }
        } else {
            console.log(`${extensionName}: No existing chat history found for ${charName}`);
            return [];
        }
    } catch (error) {
        console.error(`${extensionName}: Error loading chat history:`, error);
        return [];
    }
}

/**
 * Save chat history to character's world book
 * @param {string} charName - The name of the character
 * @param {Array} chatHistory - Array of message objects
 * @returns {Promise<boolean>} Success status
 */
async function saveChatHistoryToWorldBook(charName, chatHistory) {
    try {
        console.log(`${extensionName}: Saving ${chatHistory.length} messages for character: ${charName}`);

        // Validate and encode chat history using codec
        const validatedHistory = /** @type {any} */ (window).ChatHistoryCodec.validateChatHistory(chatHistory);
        const encodedHistory = /** @type {any} */ (window).ChatHistoryCodec.encodeChatHistory(validatedHistory);

        const saveCommand = `/tag-list name=${charName} | /setvar key=book | /findentry file={{pipe}} field=key ${charName}-chathistory | /setentryfield file={{getvar::book}} field=content uid={{pipe}} ${encodedHistory}`;
        console.log(`${extensionName}: Save command: ${saveCommand}`);

        const result = await executeSlashCommandsWithOptions(saveCommand);
        console.log(`${extensionName}: Save result:`, result);

        // Check if the command executed without throwing an error (success)
        // The result object structure indicates successful execution
        const success = result !== null && result !== undefined;
        if (success) {
            console.log(`${extensionName}: Chat history saved successfully (encoded format)`);
        } else {
            console.warn(`${extensionName}: Chat history save may have failed, result:`, result);
        }
        return success;
    } catch (error) {
        console.error(`${extensionName}: Error saving chat history:`, error);
        return false;
    }
}

/**
 * Clear chat history from character's world book
 * @param {string} charName - The name of the character
 * @returns {Promise<boolean>} Success status
 */
async function clearChatHistoryFromWorldBook(charName) {
    try {
        console.log(`${extensionName}: Clearing chat history for character: ${charName}`);
        const clearCommand = `/tag-list name=${charName} | /setvar key=book | /findentry file={{pipe}} field=key ${charName}-chathistory | /setvar key=uid || /setentryfield file={{getvar::book}} field=content uid={{getvar::uid}}`;
        console.log(`${extensionName}: Clear command: ${clearCommand}`);

        const result = await executeSlashCommandsWithOptions(clearCommand);
        console.log(`${extensionName}: Clear result:`, result);

        // Check if the command executed without throwing an error (success)
        // The result object structure indicates successful execution
        const success = result !== null && result !== undefined;
        if (success) {
            console.log(`${extensionName}: Chat history cleared successfully`);
        } else {
            console.warn(`${extensionName}: Chat history clear may have failed, result:`, result);
        }
        return success;
    } catch (error) {
        console.error(`${extensionName}: Error clearing chat history:`, error);
        return false;
    }
}

/**
 * Opens a private chat window for the specified character using a custom floating window.
 * @param {string} charName - The name of the character to chat with.
 */
async function openPrivateChatWindow(charName) {
    // Check if there's already a private chat window open (either visible or minimized)
    const existingWindow = document.querySelector('.private-chat-floating-window');
    const existingIcon = document.querySelector('.private-chat-minimized-icon');

    if (existingWindow || existingIcon) {
        console.log(`${extensionName}: Private chat window already exists, not opening new one`);

        // Show echo message and do nothing else
        try {
            await executeSlashCommandsWithOptions('/echo 正在私聊中，请先退出再开启新的私聊');
        } catch (echoError) {
            console.warn(`${extensionName}: Could not show echo message:`, echoError);
        }
        return;
    }

    let character = findChar({ name: charName });
    let isNPC = false;

    if (!character) {
        // If character card doesn't exist, create a virtual NPC character
        console.log(`${extensionName}: Character card not found for "${charName}", creating virtual NPC`);
        // Create a simple object that has the essential properties we need
        character = /** @type {any} */ ({
            name: charName,
            avatar: null, // Will use default avatar
            description: `[${charName}, an NPC character]`,
            personality: '',
            scenario: '',
            first_mes: '',
            mes_example: '',
            creatorcomment: '',
            talkativeness: 0.5,
            fav: false,
            chat: charName + ' - ' + new Date().toLocaleString(),
            create_date: new Date().toLocaleDateString('en-GB')
        });
        isNPC = true;
    }

    // This will hold the temporary chat history for the floating window
    let tempChatHistory = [];

    // Load existing chat history from world book
    try {
        const existingHistory = await loadChatHistoryFromWorldBook(character.name);
        if (existingHistory.length > 0) {
            tempChatHistory = existingHistory;
            console.log(`${extensionName}: Loaded ${existingHistory.length} messages from world book`);
        }
    } catch (loadError) {
        console.warn(`${extensionName}: Could not load existing chat history:`, loadError);
    }

    // Render the popup content from an HTML template
    const popupContent = await renderExtensionTemplateAsync(`third-party/${extensionName}`, 'private_chat_window', { charName: character.name });

    // Create custom floating window
    const floatingWindow = createFloatingWindow(popupContent, character, tempChatHistory, isNPC);

    console.log(`${extensionName}: Custom floating window created for ${isNPC ? 'NPC' : 'character'}:`, character.name);
}

/**
 * Creates a custom floating window element
 */
function createFloatingWindow(content, character, tempChatHistory, isNPC = false) {
    // Remove any existing floating window
    const existingWindow = document.querySelector('.private-chat-floating-window');
    if (existingWindow) {
        existingWindow.remove();
    }

    // Create floating window container
    const floatingWindow = document.createElement('div');
    floatingWindow.className = 'private-chat-floating-window';

    // Use temporary position (session memory) or default from fixed config
    const currentPosition = tempWindowPosition || FIXED_WINDOW_CONFIG.window_position;

    // Use temporary size (session memory) or default from fixed config
    const currentWindowWidth = window.innerWidth <= 1000 ? FIXED_WINDOW_CONFIG.popup_width_mobile : FIXED_WINDOW_CONFIG.popup_width;
    const currentSize = tempWindowSize || {
        width: currentWindowWidth,
        height: FIXED_WINDOW_CONFIG.popup_height
    };

    // Set position and size dynamically (other styles handled by CSS)
    floatingWindow.style.left = currentPosition.left;
    floatingWindow.style.top = currentPosition.top;
    floatingWindow.style.width = currentSize.width;
    floatingWindow.style.height = currentSize.height;

    // Set the content
    floatingWindow.innerHTML = content;

    // Add to document body
    document.body.appendChild(floatingWindow);

    // Initialize the floating window functionality
    initializeFloatingWindow(floatingWindow, character, tempChatHistory, isNPC);

    return floatingWindow;
}

/**
 * Initializes the floating window functionality
 */
function initializeFloatingWindow(windowElement, character, tempChatHistory, isNPC = false) {
    console.log(`${extensionName}: Initializing floating window for character:`, character.name);

    // Get DOM elements
    const chatArea = windowElement.querySelector('.private-chat-area');
    const input = windowElement.querySelector('.private-chat-input');
    const sendButton = windowElement.querySelector('.private-chat-send-button');
    const regenerateButton = windowElement.querySelector('.private-chat-regenerate-button');
    const saveButton = windowElement.querySelector('.private-chat-save-button');
    const clearButton = windowElement.querySelector('.private-chat-clear-button');
    const closeButton = windowElement.querySelector('.private-chat-close-button');
    const minimizeButton = windowElement.querySelector('.private-chat-minimize-button');

    console.log(`${extensionName}: DOM elements found:`, {
        chatArea: !!chatArea,
        input: !!input,
        sendButton: !!sendButton,
        regenerateButton: !!regenerateButton,
        saveButton: !!saveButton,
        clearButton: !!clearButton,
        closeButton: !!closeButton,
        minimizeButton: !!minimizeButton
    });

    if (!chatArea || !input || !sendButton) {
        console.error(`${extensionName}: Failed to find required DOM elements`);
        return;
    }

    // Add a welcome message to show the chat area is working
    const welcomeMessage = {
        id: generateMessageId(),
        name: `${name2} ` + t`Operation System`,
        mes: t`Chatting start with` + ' ' + `**${character.name}** ${isNPC ? ' (This is an NPC character)' : ''}`,
        is_user: false
    };
    // tempChatHistory.push(welcomeMessage);

    // Add message to UI function
    const addMessageToUI = (message) => {
        const messageDiv = document.createElement('div');
        messageDiv.classList.add('private-chat-message', message.is_user ? 'user' : 'bot');
        messageDiv.setAttribute('data-message-id', message.id); // Store message ID

        const avatar = document.createElement('div');
        avatar.classList.add('avatar_s');
        const avatarSrc = message.is_user ? getUserAvatar(user_avatar) : getCharacterAvatar(character, isNPC);
        avatar.style.backgroundImage = `url('${avatarSrc}')`;

        const contentDiv = document.createElement('div');
        contentDiv.classList.add('content');

        const nameDiv = document.createElement('div');
        nameDiv.classList.add('name');
        nameDiv.textContent = message.name;

        const textDiv = document.createElement('div');
        textDiv.classList.add('message-text');
        textDiv.innerHTML = renderMarkdown(message.mes);

        // Create message actions container
        const actionsDiv = document.createElement('div');
        actionsDiv.classList.add('message-actions');

        // Add edit button for user messages
        if (message.is_user) {
            const editButton = document.createElement('button');
            editButton.classList.add('message-action-btn', 'edit-btn');
            editButton.innerHTML = `
                <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
                    <path d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04c.39-.39.39-1.02 0-1.41l-2.34-2.34c-.39-.39-1.02-.39-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z"/>
                </svg>
            `;
            editButton.title = '编辑消息';
            actionsDiv.appendChild(editButton);
        }

        // Add delete button for all messages
        const deleteButton = document.createElement('button');
        deleteButton.classList.add('message-action-btn', 'delete-btn');
        deleteButton.innerHTML = `
            <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
                <path d="M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z"/>
            </svg>
        `;
        deleteButton.title = '删除消息';
        actionsDiv.appendChild(deleteButton);

        contentDiv.append(nameDiv, textDiv);
        messageDiv.append(avatar, contentDiv, actionsDiv);

        chatArea.appendChild(messageDiv);

        // Enhanced auto-scroll to bottom
        setTimeout(() => {
            chatArea.scrollTop = chatArea.scrollHeight;
        }, 10);

        // Trigger new message notification if window is minimized
        if (windowElement.style.display === 'none') {
            triggerNewMessageNotification();
        }
    };

    // Handle message deletion
    const handleDeleteMessage = (messageId) => {
        // Create delete confirmation overlay
        const overlay = document.createElement('div');
        overlay.className = 'delete-confirm-overlay';
        overlay.innerHTML = `
            <div class="delete-confirm-dialog">
                <h4>确认删除</h4>
                <p>确定要删除这条消息吗？此操作不可恢复。</p>
                <div class="delete-confirm-buttons">
                    <button class="menu_button delete-cancel-btn">取消</button>
                    <button class="menu_button delete-confirm-btn">删除</button>
                </div>
            </div>
        `;

        // Add to document
        document.body.appendChild(overlay);

        // Handle cancel
        overlay.querySelector('.delete-cancel-btn').addEventListener('click', () => {
            overlay.remove();
        });

        // Handle confirm
        overlay.querySelector('.delete-confirm-btn').addEventListener('click', () => {
            // Remove from tempChatHistory
            const success = removeMessageById(tempChatHistory, messageId);
            if (success) {
                // Remove from UI
                const messageElement = chatArea.querySelector(`[data-message-id="${messageId}"]`);
                if (messageElement) {
                    messageElement.remove();
                }
                console.log(`${extensionName}: Message ${messageId} deleted`);
            }
            overlay.remove();
        });

        // Close on overlay click
        overlay.addEventListener('click', (e) => {
            if (e.target === overlay) {
                overlay.remove();
            }
        });
    };

    // Handle message editing
    const handleEditMessage = (messageId) => {
        const message = findMessageById(tempChatHistory, messageId);
        if (!message || !message.is_user) {
            console.warn(`${extensionName}: Cannot edit non-user message or message not found`);
            return;
        }

        const messageElement = chatArea.querySelector(`[data-message-id="${messageId}"]`);
        if (!messageElement) return;

        const textDiv = messageElement.querySelector('.message-text');
        const actionsDiv = messageElement.querySelector('.message-actions');

        // Store original content
        const originalText = message.mes;

        // Create textarea for editing
        const textarea = document.createElement('textarea');
        textarea.value = originalText;
        textarea.className = 'edit-textarea';


        // Replace text with textarea
        textDiv.innerHTML = '';
        textDiv.appendChild(textarea);

        // Replace action buttons with save/cancel
        actionsDiv.innerHTML = `
            <button class="message-action-btn save-edit-btn" title="保存">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
                    <path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z"/>
                </svg>
            </button>
            <button class="message-action-btn cancel-edit-btn" title="取消">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
                    <path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/>
                </svg>
            </button>
        `;

        // Handle save
        actionsDiv.querySelector('.save-edit-btn').addEventListener('click', () => {
            const newText = textarea.value.trim();
            if (newText) {
                // Update message in tempChatHistory
                updateMessageById(tempChatHistory, messageId, { mes: newText });
                console.log(`${extensionName}: Message ${messageId} updated`);

                // Restore normal display with updated text
                textDiv.innerHTML = renderMarkdown(newText);
            } else {
                // If empty, restore original text
                textDiv.innerHTML = renderMarkdown(originalText);
            }

            // Restore action buttons
            actionsDiv.innerHTML = `
                <button class="message-action-btn edit-btn" title="编辑消息">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
                        <path d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04c.39-.39.39-1.02 0-1.41l-2.34-2.34c-.39-.39-1.02-.39-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z"/>
                    </svg>
                </button>
                <button class="message-action-btn delete-btn" title="删除消息">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
                        <path d="M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z"/>
                    </svg>
                </button>
            `;
        });

        // Handle cancel
        actionsDiv.querySelector('.cancel-edit-btn').addEventListener('click', () => {
            // Restore original content
            textDiv.innerHTML = renderMarkdown(originalText);

            // Restore action buttons
            actionsDiv.innerHTML = `
                <button class="message-action-btn edit-btn" title="编辑消息">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
                        <path d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04c.39-.39.39-1.02 0-1.41l-2.34-2.34c-.39-.39-1.02-.39-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z"/>
                    </svg>
                </button>
                <button class="message-action-btn delete-btn" title="删除消息">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
                        <path d="M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z"/>
                    </svg>
                </button>
            `;
        });

        // Focus on textarea
        textarea.focus();
        textarea.select();
    };

    // Delegate message action events
    chatArea.addEventListener('click', (e) => {
        const target = e.target.closest('.message-action-btn');
        if (!target) return;

        const messageElement = target.closest('.private-chat-message');
        if (!messageElement) return;

        const messageId = messageElement.getAttribute('data-message-id');
        if (!messageId) return;

        if (target.classList.contains('delete-btn')) {
            handleDeleteMessage(messageId);
        } else if (target.classList.contains('edit-btn')) {
            handleEditMessage(messageId);
        }
    });

    // Display existing chat history or welcome message
    if (tempChatHistory.length > 0) {
        // Display all existing messages from history
        tempChatHistory.forEach(message => {
            addMessageToUI(message);
        });
        console.log(`${extensionName}: Displayed ${tempChatHistory.length} messages from history`);
    } else {
        // Display the welcome message only if no history exists
        addMessageToUI(welcomeMessage);
    }

    // Handle send message
    const handleSend = async () => {
        console.log(`${extensionName}: handleSend called`);

        const inputElement = /** @type {HTMLTextAreaElement} */ (input);
        const userMessage = inputElement.value.trim();
        console.log(`${extensionName}: User message:`, userMessage);

        if (!userMessage) {
            console.log(`${extensionName}: Empty message, returning`);
            return;
        }

        // Add user message to history and UI
        const userMessageObj = {
            id: generateMessageId(),
            name: name1,
            mes: userMessage,
            is_user: true
        };
        tempChatHistory.push(userMessageObj);
        addMessageToUI(userMessageObj);
        inputElement.value = '';
        inputElement.style.height = 'auto';

        // Lock input controls while processing
        setInputLocked(input, sendButton, regenerateButton, saveButton, clearButton, true);

        console.log(`${extensionName}: User message added to history and UI`);
        // set a timeout to allow UI update
        setTimeout(() => {
            chatArea.scrollTop = chatArea.scrollHeight;
        }, 10);

        // Add delay before character starts responding
        const responseDelay = extension_settings[extensionName].response_delay || 1500;
        console.log(`${extensionName}: Waiting ${responseDelay}ms before character response`);

        setTimeout(async () => {
            // Add thinking indicator after delay
            const thinkingMessage = {
                id: generateMessageId(),
                name: character.name,
                mes: '*' + t`Thinking...` + '*',
                is_user: false
            };
            tempChatHistory.push(thinkingMessage); // Add to history first
            addMessageToUI(thinkingMessage);
            const thinkingElement = chatArea.lastElementChild.querySelector('.content div:last-child');

            try {
                console.log(`${extensionName}: Generating response for ${isNPC ? 'NPC' : 'character'}:`, character.name);

                // Build a simple prompt for the temporary chat
                let description;
                if (isNPC) {
                    // For NPCs, use a simple description since we don't have a character card
                    description = character.description;
                } else {
                    // For existing characters, use the character card description
                    const cardFields = getCharacterCardFields({ chid: getCharIndex(character) });
                    description = cardFields.description;
                }

                const prompt = `${description}\n[目前是${name1}与${character.name}的私聊对话:]\n${tempChatHistory.map(m => `[${m.name}]: ${m.mes}`).join('\n')}\n\n[ IF: (${character.name}不属于${name1}的关系网 is TRUE) AND (${character.name}属于${name2}的关系网 is TRUE) AND (${character.name}在本轮之前的上下文记录中没有与${name1}建立过联系 is TRUE) - all conditions should be true, THEN: (请以系统身份拒绝回复，并输出：'*[系统提示] ${character.name}无法与你进行私聊，你们尚未建立关系。*'), ELSE: (请只以${character.name}的身份进行回复) ]\n`;

                console.log(`${extensionName}: Generated prompt:`, prompt);

                const botReply = await generateQuietPrompt({ quietPrompt: prompt });
                // const genCommand = `/gen name=${character.name} lock=off as=char ${prompt}`;
                // const botReply = (await executeSlashCommandsWithOptions(genCommand)).pipe;

                console.log(`${extensionName}: Bot reply received:`, botReply);

                // Update the thinking message in both UI and history
                thinkingMessage.mes = botReply;
                thinkingElement.innerHTML = renderMarkdown(botReply);

                // Check for new message notification after bot reply
                if (windowElement.style.display === 'none') {
                    triggerNewMessageNotification();
                }

                // Scroll to bottom after bot reply update
                setTimeout(() => {
                    chatArea.scrollTop = chatArea.scrollHeight;
                }, 10);

                // Unlock input controls after bot reply
                setInputLocked(input, sendButton, regenerateButton, saveButton, clearButton, false);
            } catch (error) {
                console.error(`${extensionName}: Error in private chat generation:`, error);
                thinkingElement.textContent = 'Error: Could not get a reply.';

                // Check for new message notification after error message
                if (windowElement.style.display === 'none') {
                    triggerNewMessageNotification();
                }

                // Scroll to bottom even on error
                setTimeout(() => {
                    chatArea.scrollTop = chatArea.scrollHeight;
                }, 10);

                // Unlock input controls even on error
                setInputLocked(input, sendButton, regenerateButton, saveButton, clearButton, false);
            }
        }, responseDelay);
    };

    // Handle regenerate message
    const handleRegenerate = async () => {
        console.log(`${extensionName}: handleRegenerate called`);

        if (tempChatHistory.length === 0) {
            console.log(`${extensionName}: No chat history for regeneration`);
            return;
        }

        // Check if the last message is from the bot
        const lastMessage = tempChatHistory[tempChatHistory.length - 1];
        if (!lastMessage.is_user) {
            // Remove the last bot message from history and UI
            tempChatHistory.pop();
            const lastMessageElement = chatArea.querySelector(`[data-message-id="${lastMessage.id}"]`);
            if (lastMessageElement) {
                lastMessageElement.remove();
            }
        }

        // If no messages left after removal, can't regenerate
        if (tempChatHistory.length === 0) {
            console.log(`${extensionName}: No user messages for regeneration`);
            return;
        }

        // Lock input controls while processing
        setInputLocked(input, sendButton, regenerateButton, saveButton, clearButton, true);

        // Add delay before character starts responding
        const responseDelay = extension_settings[extensionName].response_delay || 1500;

        setTimeout(async () => {
            // Add thinking indicator after delay
            const thinkingMessage = {
                id: generateMessageId(),
                name: character.name,
                mes: '*' + t`Thinking...` + '*',
                is_user: false
            };
            tempChatHistory.push(thinkingMessage); // Add to history first
            addMessageToUI(thinkingMessage);
            const thinkingElement = chatArea.lastElementChild.querySelector('.message-text');

            try {
                // Build a simple prompt for the temporary chat
                let description;
                if (isNPC) {
                    description = `${character.name}是一个NPC角色，没有具体的角色卡片信息。`;
                } else {
                    description = `${character.name}的信息：\n角色描述：${character.description || '暂无描述'}\n性格：${character.personality || '暂无'}`;
                }

                const prompt = `${description}\n[目前是${name1}与${character.name}的私聊对话:]\n${tempChatHistory.map(m => `[${m.name}]: ${m.mes}`).join('\n')}\n\n[ IF: (${character.name}不属于${name1}的关系网 is TRUE) AND (${character.name}属于${name2}的关系网 is TRUE) AND (${character.name}在本轮之前的上下文记录中没有与${name1}建立过联系 is TRUE) - all conditions should be true, THEN: (请以系统身份拒绝回复，并输出：'*[系统提示] ${character.name}无法与你进行私聊，你们尚未建立关系。*'), ELSE: (请只以${character.name}的身份进行回复) ]\n`;

                console.log(`${extensionName}: Generated regeneration prompt:`, prompt);

                const botReply = await generateQuietPrompt({ quietPrompt: prompt });

                console.log(`${extensionName}: Bot regeneration reply received:`, botReply);

                // Update the thinking message in both UI and history
                thinkingMessage.mes = botReply;
                thinkingElement.innerHTML = renderMarkdown(botReply);

                // Check for new message notification after bot reply
                if (windowElement.style.display === 'none') {
                    triggerNewMessageNotification();
                }

                // Scroll to bottom after bot reply update
                setTimeout(() => {
                    chatArea.scrollTop = chatArea.scrollHeight;
                }, 10);

                // Unlock input controls after bot reply
                setInputLocked(input, sendButton, regenerateButton, saveButton, clearButton, false);
            } catch (error) {
                console.error(`${extensionName}: Error in regeneration:`, error);
                thinkingElement.textContent = 'Error: Could not regenerate reply.';

                // Check for new message notification after error message
                if (windowElement.style.display === 'none') {
                    triggerNewMessageNotification();
                }

                // Scroll to bottom even on error
                setTimeout(() => {
                    chatArea.scrollTop = chatArea.scrollHeight;
                }, 10);

                // Unlock input controls even on error
                setInputLocked(input, sendButton, regenerateButton, saveButton, clearButton, false);
            }
        }, responseDelay);
    };

    // Handle save summary
    const handleSaveSummary = async () => {
        console.log(`${extensionName}: Checking chat history for summary...`, tempChatHistory);

        if (tempChatHistory.length === 0) {
            console.log(`${extensionName}: No chat history to summarize`);
            alert('没有聊天记录可以总结');
            return;
        }

        // Lock input controls during save process
        setInputLocked(input, sendButton, regenerateButton, saveButton, clearButton, true);

        // Show saving notification using /echo command
        try {
            await executeSlashCommandsWithOptions('/echo 🔄 正在保存情报到主聊天...');
        } catch (echoError) {
            console.warn(`${extensionName}: Could not show echo message:`, echoError);
        }

        try {
            console.log(`${extensionName}: Generating summary for ${tempChatHistory.length} messages...`);
            const chatLog = tempChatHistory.map(msg => `${msg.name}: ${msg.mes}`).join('\n');
            console.log(`${extensionName}: Chat log to summarize:`, chatLog);

            if (!chatLog.trim()) {
                console.error(`${extensionName}: Chat log is empty after processing`);
                alert('聊天记录为空，无法生成摘要');
                return;
            }

            const summaryPrompt = extension_settings[extensionName].summary_prompt
                .replace(/\{\{chat_log\}\}/g, chatLog)
                .replace(/\{\{username\}\}/g, name1)
                .replace(/\{\{charname\}\}/g, character.name);
            console.log(`${extensionName}: Summary prompt:`, summaryPrompt);

            let summary = await generateQuietPrompt({ quietPrompt: summaryPrompt });

            if (summary) {
                summary = summary.trim();
                sendSystemMessage('generic', `来自${character.name}的情报:\n${summary}`);
                console.log(`${extensionName}: Summary saved to chat`);

                // Execute post-summary command if configured
                const postSummaryCommand = extension_settings[extensionName].post_summary_command;
                if (postSummaryCommand && postSummaryCommand.trim()) {
                    try {
                        console.log(`${extensionName}: Executing post-summary command:`, postSummaryCommand);

                        // Get current main character name for {{char}} placeholder
                        const mainCharName = (this_chid !== undefined && characters[this_chid]) ? characters[this_chid].name : '';

                        // Replace placeholders in the command
                        const processedCommand = postSummaryCommand
                            .replace(/\{\{summary\}\}/g, summary)
                            .replace(/\{\{charname\}\}/g, character.name)  // NPC name from private chat
                            .replace(/\{\{char\}\}/g, mainCharName)        // Main character name
                            .replace(/\{\{username\}\}/g, name1);

                        console.log(`${extensionName}: Processed command:`, processedCommand);

                        // Execute the slash command
                        await executeSlashCommandsWithOptions(processedCommand, {
                            handleParserErrors: true,
                            scope: null,
                            parserFlags: null,
                            abortController: null,
                            onProgress: null,
                            source: 'private-floating-chat-window'
                        });

                        console.log(`${extensionName}: Post-summary command executed successfully`);
                        try {
                            await executeSlashCommandsWithOptions('/echo ✅ 情报已保存到主聊天，并执行了后续命令');
                        } catch (echoError) {
                            console.warn(`${extensionName}: Could not show success echo:`, echoError);
                        }
                    } catch (commandError) {
                        console.error(`${extensionName}: Error executing post-summary command:`, commandError);
                        try {
                            await executeSlashCommandsWithOptions('/echo ⚠️ 情报已保存到主聊天，但执行后续命令时出错');
                        } catch (echoError) {
                            console.warn(`${extensionName}: Could not show error echo:`, echoError);
                        }
                    }
                } else {
                    try {
                        await executeSlashCommandsWithOptions('/echo ✅ 情报已保存到主聊天');
                    } catch (echoError) {
                        console.warn(`${extensionName}: Could not show success echo:`, echoError);
                    }
                }

                // Unlock input controls after successful save
                setInputLocked(input, sendButton, regenerateButton, saveButton, clearButton, false);
            } else {
                console.error(`${extensionName}: Generated summary is empty`);
                try {
                    await executeSlashCommandsWithOptions('/echo ❌ 生成的摘要为空');
                } catch (echoError) {
                    console.warn(`${extensionName}: Could not show error echo:`, echoError);
                }
                // Unlock input controls even if summary is empty
                setInputLocked(input, sendButton, regenerateButton, saveButton, clearButton, false);
            }
            // Don't automatically close the window - user might want to continue chatting
        } catch (error) {
            console.error(`${extensionName}: Error generating summary:`, error);
            try {
                await executeSlashCommandsWithOptions('/echo ❌ 生成摘要时发生错误');
            } catch (echoError) {
                console.warn(`${extensionName}: Could not show error echo:`, echoError);
            }
            // Unlock input controls on error
            setInputLocked(input, sendButton, regenerateButton, saveButton, clearButton, false);
        }
    };

    // Handle close
    const handleClose = async () => {
        console.log(`${extensionName}: Closing floating window`);

        // Always save chat history when closing (simplified logic)
        if (tempChatHistory.length > 0) {
            try {
                console.log(`${extensionName}: Saving chat history before closing...`);
                const saveSuccess = await saveChatHistoryToWorldBook(character.name, tempChatHistory);
                if (saveSuccess) {
                    console.log(`${extensionName}: Chat history saved successfully before closing`);
                    try {
                        await executeSlashCommandsWithOptions('/echo ✅ 聊天记录已保存');
                    } catch (echoError) {
                        console.warn(`${extensionName}: Could not show save echo:`, echoError);
                    }
                } else {
                    console.warn(`${extensionName}: Failed to save chat history before closing`);
                    try {
                        await executeSlashCommandsWithOptions('/echo ⚠️ 聊天记录保存失败');
                    } catch (echoError) {
                        console.warn(`${extensionName}: Could not show save warning echo:`, echoError);
                    }
                }
            } catch (saveError) {
                console.error(`${extensionName}: Error saving chat history before closing:`, saveError);
                try {
                    await executeSlashCommandsWithOptions('/echo ❌ 保存聊天记录时发生错误');
                } catch (echoError) {
                    console.warn(`${extensionName}: Could not show save error echo:`, echoError);
                }
            }
        }

        // Clear new message notification
        clearNewMessageNotification();

        // Clear temporary position and size memory when window is closed
        tempWindowPosition = null;
        tempIconPosition = null;
        tempWindowSize = null;

        // Disconnect resize observer if it exists
        if (windowElement._resizeObserver) {
            windowElement._resizeObserver.disconnect();
        }

        // Remove window resize listener if it exists
        if (windowElement._windowResizeHandler) {
            window.removeEventListener('resize', windowElement._windowResizeHandler);
        }

        // Remove any existing minimized icon as well
        const existingIcon = document.querySelector('.private-chat-minimized-icon');
        if (existingIcon) {
            existingIcon.remove();
        }

        windowElement.remove();
    };

    // Handle clear chat history
    const handleClear = async () => {
        console.log(`${extensionName}: Clearing chat history`);

        // Show confirmation dialog
        const confirmed = confirm('确定要清空所有聊天记录吗？此操作不可恢复。');
        if (!confirmed) {
            return;
        }

        try {
            // Lock input controls during clear process
            setInputLocked(input, sendButton, regenerateButton, saveButton, clearButton, true);

            // Show clearing notification
            try {
                await executeSlashCommandsWithOptions('/echo 🔄 正在清空聊天记录...');
            } catch (echoError) {
                console.warn(`${extensionName}: Could not show clear echo:`, echoError);
            }

            // Clear from world book
            const clearSuccess = await clearChatHistoryFromWorldBook(character.name);

            if (clearSuccess) {
                console.log(`${extensionName}: Chat history cleared successfully from world book`);

                // Clear local chat history
                tempChatHistory.length = 0;

                // Clear UI chat area
                chatArea.innerHTML = '';

                // Add welcome message again
                const welcomeMessage = {
                    id: generateMessageId(),
                    name: `${name2} ` + t`Operation System`,
                    mes: t`Chatting start with` + ' ' + `**${character.name}** ${isNPC ? ' (This is an NPC character)' : ''}`,
                    is_user: false
                };
                addMessageToUI(welcomeMessage);

                try {
                    await executeSlashCommandsWithOptions('/echo ✅ 聊天记录已清空');
                } catch (echoError) {
                    console.warn(`${extensionName}: Could not show success echo:`, echoError);
                }
            } else {
                console.warn(`${extensionName}: Failed to clear chat history from world book`);
                try {
                    await executeSlashCommandsWithOptions('/echo ⚠️ 清空聊天记录失败');
                } catch (echoError) {
                    console.warn(`${extensionName}: Could not show failure echo:`, echoError);
                }
            }
        } catch (error) {
            console.error(`${extensionName}: Error clearing chat history:`, error);
            try {
                await executeSlashCommandsWithOptions('/echo ❌ 清空聊天记录时发生错误');
            } catch (echoError) {
                console.warn(`${extensionName}: Could not show error echo:`, echoError);
            }
        } finally {
            // Unlock input controls
            setInputLocked(input, sendButton, regenerateButton, saveButton, clearButton, false);
        }
    };

    // Handle minimize
    const handleMinimize = () => {
        console.log(`${extensionName}: Minimizing floating window`);

        // Create minimized icon if it doesn't exist
        let minimizedIcon = document.querySelector('.private-chat-minimized-icon');
        if (!minimizedIcon) {
            minimizedIcon = document.createElement('div');
            minimizedIcon.className = 'private-chat-minimized-icon';
            minimizedIcon.innerHTML = `
                <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
                    <path d="M20 2H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h4l4 4 4-4h4c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2z"/>
                    <circle cx="8" cy="10" r="1"/>
                    <circle cx="12" cy="10" r="1"/>
                    <circle cx="16" cy="10" r="1"/>
                </svg>
                <span>Chat</span>
            `;

            // Use temporary position (session memory) or default from fixed config
            // Choose different default position for mobile
            const defaultPosition = (window.innerWidth <= 1000) ?
                FIXED_WINDOW_CONFIG.minimized_icon_position_mobile :
                FIXED_WINDOW_CONFIG.minimized_icon_position;
            const currentIconPos = tempIconPosition || defaultPosition;
            console.log(`${extensionName}: Current icon position:`, currentIconPos);

            // Set position properties dynamically based on session memory
            const iconElement = /** @type {HTMLDivElement} */ (minimizedIcon);
            iconElement.style.position = 'fixed';

            // Simplified positioning: always use left/top
            const leftValue = (currentIconPos.left && currentIconPos.left !== '' && currentIconPos.left !== 'unset') ? currentIconPos.left : '';
            const topValue = (currentIconPos.top && currentIconPos.top !== '' && currentIconPos.top !== 'unset') ? currentIconPos.top : '';

            if (leftValue) iconElement.style.left = leftValue;
            if (topValue) iconElement.style.top = topValue;

            console.log(`${extensionName}: Applied left/top position:`, leftValue || 'CSS default', topValue || 'CSS default');

            // Add hover effect
            minimizedIcon.addEventListener('mouseenter', () => {
                /** @type {HTMLDivElement} */ (minimizedIcon).style.transform = 'scale(1.1)';
            });
            minimizedIcon.addEventListener('mouseleave', () => {
                /** @type {HTMLDivElement} */ (minimizedIcon).style.transform = 'scale(1)';
            });

            // Add click to restore (with drag detection)
            let dragStartPos = { x: 0, y: 0 };
            let isDraggedIcon = false;

            minimizedIcon.addEventListener('mousedown', (e) => {
                const mouseEvent = /** @type {MouseEvent} */ (e);
                dragStartPos = { x: mouseEvent.clientX, y: mouseEvent.clientY };
                isDraggedIcon = false;
            });

            minimizedIcon.addEventListener('mousemove', (e) => {
                const mouseEvent = /** @type {MouseEvent} */ (e);
                const distance = Math.sqrt(
                    Math.pow(mouseEvent.clientX - dragStartPos.x, 2) +
                    Math.pow(mouseEvent.clientY - dragStartPos.y, 2)
                );
                if (distance > 5) {
                    isDraggedIcon = true;
                }
            });

            minimizedIcon.addEventListener('click', (e) => {
                if (!isDraggedIcon) {
                    // Clear new message notification when window is restored
                    clearNewMessageNotification();

                    // Save current icon position before removing it
                    const iconElement = /** @type {HTMLElement} */ (minimizedIcon);
                    const iconStyle = getComputedStyle(iconElement);

                    // Initialize position object - simplified to only use left/top
                    const currentIconPos = { left: '', top: '' };

                    // Get effective position values (prioritize inline styles, fallback to computed styles)
                    // Only save left/top values since we're using simplified positioning
                    const leftValue = iconElement.style.left || iconStyle.left;
                    const topValue = iconElement.style.top || iconStyle.top;

                    if (leftValue && leftValue !== 'unset' && leftValue !== 'auto') {
                        currentIconPos.left = leftValue;
                    }
                    if (topValue && topValue !== 'unset' && topValue !== 'auto') {
                        currentIconPos.top = topValue;
                    }

                    // Update temporary icon position
                    tempIconPosition = currentIconPos;
                    console.log(`${extensionName}: Saved icon position before restore:`, tempIconPosition);

                    // Restore window to last temporary position (session memory) or default from fixed config
                    const currentPosition = tempWindowPosition || FIXED_WINDOW_CONFIG.window_position;

                    // Simple restore without transforms
                    windowElement.style.left = currentPosition.left;
                    windowElement.style.top = currentPosition.top;
                    windowElement.style.transform = 'none';
                    windowElement.style.marginLeft = '0';
                    windowElement.style.marginTop = '0';

                    // Restore size if available
                    if (tempWindowSize) {
                        windowElement.style.width = tempWindowSize.width;
                        windowElement.style.height = tempWindowSize.height;
                    }

                    windowElement.style.transition = '';
                    windowElement.style.opacity = '1';
                    windowElement.style.visibility = 'visible';
                    windowElement.style.display = 'flex';

                    // Always reconnect resize observer after restore
                    const resizeObserver = new ResizeObserver(entries => {
                        for (let entry of entries) {
                            const element = /** @type {HTMLElement} */ (entry.target);
                            // Use offsetWidth/offsetHeight to match what we restore
                            const width = element.offsetWidth;
                            const height = element.offsetHeight;
                            // Save size to temporary memory (session only)
                            tempWindowSize = {
                                width: width + 'px',
                                height: height + 'px'
                            };
                            console.log(`${extensionName}: Window resized to:`, tempWindowSize);
                        }
                    });
                    resizeObserver.observe(windowElement);
                    windowElement._resizeObserver = resizeObserver;

                    // Scroll chat area to bottom after window is restored
                    setTimeout(() => {
                        const chatArea = windowElement.querySelector('.private-chat-area');
                        if (chatArea) {
                            chatArea.scrollTop = chatArea.scrollHeight;
                            console.log(`${extensionName}: Scrolled to bottom after window restore`);
                        }
                    }, 50); // Small delay to ensure window is fully visible

                    // Remove minimized icon
                    minimizedIcon.remove();
                }
            });

            // Make minimized icon draggable
            makeDraggable(minimizedIcon, minimizedIcon);

            document.body.appendChild(minimizedIcon);
            console.log(`${extensionName}: Minimized icon created and positioned`);
        }

        // Disconnect resize observer while minimized to avoid incorrect size readings
        if (windowElement._resizeObserver) {
            windowElement._resizeObserver.disconnect();
            windowElement._resizeObserver = null;
        }

        // Reset notification state when minimizing (fresh start)
        clearNewMessageNotification();

        // Hide the main window immediately without animation
        windowElement.style.display = 'none';
    };

    // Bind events using vanilla JavaScript
    sendButton.addEventListener('click', (event) => {
        console.log(`${extensionName}: Send button clicked`);
        event.preventDefault();
        handleSend();
    });

    // Handle regenerate button
    if (regenerateButton) {
        regenerateButton.addEventListener('click', (event) => {
            console.log(`${extensionName}: Regenerate button clicked`);
            event.preventDefault();
            handleRegenerate();
        });
    }

    input.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' && !event.shiftKey) {
            console.log(`${extensionName}: Enter key pressed`);
            event.preventDefault();
            handleSend();
        }
    });

    // Auto-resize textarea
    input.addEventListener('input', function () {
        /** @type {HTMLTextAreaElement} */ (this).style.height = 'auto';
        /** @type {HTMLTextAreaElement} */ (this).style.height = (/** @type {HTMLTextAreaElement} */ (this).scrollHeight) + 'px';
    });

    // Handle save button
    if (saveButton) {
        saveButton.addEventListener('click', (event) => {
            console.log(`${extensionName}: Save button clicked`);
            event.preventDefault();
            handleSaveSummary();
        });
    }

    // Handle clear button
    if (clearButton) {
        clearButton.addEventListener('click', (event) => {
            console.log(`${extensionName}: Clear button clicked`);
            event.preventDefault();
            handleClear();
        });
    }

    // Handle close button
    if (closeButton) {
        closeButton.addEventListener('click', (event) => {
            console.log(`${extensionName}: Close button clicked`);
            event.preventDefault();
            handleClose();
        });
    }

    // Handle minimize button
    if (minimizeButton) {
        minimizeButton.addEventListener('click', (event) => {
            console.log(`${extensionName}: Minimize button clicked`);
            event.preventDefault();
            handleMinimize();
        });
    }

    // Make window draggable by header
    const header = windowElement.querySelector('.private-chat-header');
    if (header) {
        makeDraggable(windowElement, header);
    }

    // Add resize observer to save size changes
    const resizeObserver = new ResizeObserver(entries => {
        for (let entry of entries) {
            const element = /** @type {HTMLElement} */ (entry.target);
            // Use offsetWidth/offsetHeight to match what we restore
            const width = element.offsetWidth;
            const height = element.offsetHeight;
            // Save size to temporary memory (session only)
            tempWindowSize = {
                width: width + 'px',
                height: height + 'px'
            };
            console.log(`${extensionName}: Window resized to:`, tempWindowSize);
        }
    });
    resizeObserver.observe(windowElement);

    // Store the observer so we can disconnect it when closing
    windowElement._resizeObserver = resizeObserver;

    // Add window resize listener to adjust minimized icon position if needed
    const windowResizeHandler = () => {
        // Adjust minimized icon position if it exists and might be out of bounds
        const minimizedIcon = document.querySelector('.private-chat-minimized-icon');
        if (minimizedIcon) {
            const iconElement = /** @type {HTMLElement} */ (minimizedIcon);
            const iconRect = iconElement.getBoundingClientRect();
            const iconWidth = iconElement.offsetWidth;
            const iconHeight = iconElement.offsetHeight;

            // Check if icon is out of bounds
            const isOutOfBounds =
                iconRect.right > window.innerWidth ||
                iconRect.bottom > window.innerHeight ||
                iconRect.left < 0 ||
                iconRect.top < 0;

            if (isOutOfBounds) {
                // Move icon to a safe position using left/top positioning
                const safeLeft = Math.max(10, Math.min(window.innerWidth - iconWidth - 10, 20));
                const safeTop = Math.max(10, Math.min(window.innerHeight - iconHeight - 10, 20));

                iconElement.style.left = safeLeft + 'px';
                iconElement.style.top = safeTop + 'px';

                // Update temporary position using left/top positioning
                tempIconPosition = {
                    left: safeLeft + 'px',
                    top: safeTop + 'px'
                };

                console.log(`${extensionName}: Minimized icon repositioned due to browser resize:`, tempIconPosition);
            }
        }
    };

    // Add the resize listener
    window.addEventListener('resize', windowResizeHandler);

    // Store the handler so we can remove it when the window is closed
    windowElement._windowResizeHandler = windowResizeHandler;

    console.log(`${extensionName}: Floating window initialization complete`);
}

/**
 * Makes an element draggable by clicking and dragging a handle
 */
function makeDraggable(element, handle) {
    let isDragging = false;
    let offset = { x: 0, y: 0 };

    handle.addEventListener('mousedown', (e) => {
        isDragging = true;
        const rect = element.getBoundingClientRect();
        offset.x = e.clientX - rect.left;
        offset.y = e.clientY - rect.top;
        e.preventDefault();
        e.stopPropagation(); // Prevent triggering click event
    });

    document.addEventListener('mousemove', (e) => {
        if (!isDragging) return;
        const x = e.clientX - offset.x;
        const y = e.clientY - offset.y;

        // Check if this is a minimized icon (fixed position) or main window
        const isMinimizedIcon = element.classList.contains('private-chat-minimized-icon');

        if (isMinimizedIcon) {
            // For fixed positioned elements, use viewport coordinates
            const maxX = window.innerWidth - element.offsetWidth;
            const maxY = window.innerHeight - element.offsetHeight;

            const clampedX = Math.max(0, Math.min(x, maxX));
            const clampedY = Math.max(0, Math.min(y, maxY));

            element.style.left = clampedX + 'px';
            element.style.top = clampedY + 'px';
        } else {
            // For main window, clear margin and use left/top positioning
            element.style.left = x + 'px';
            element.style.top = y + 'px';
            element.style.marginLeft = '0';
            element.style.marginTop = '0';
            element.style.transform = 'none';
        }
    });

    document.addEventListener('mouseup', (e) => {
        if (isDragging) {
            isDragging = false;

            // Save position when drag ends (temporary session memory only)
            const isMinimizedIcon = element.classList.contains('private-chat-minimized-icon');

            if (isMinimizedIcon) {
                // Save minimized icon position to temporary memory
                tempIconPosition = {
                    left: element.style.left,
                    top: element.style.top
                };
                console.log(`${extensionName}: Saved temporary icon position:`, tempIconPosition);

                // Preserve notification state opacity after drag
                if (hasNewMessage) {
                    // Don't reset opacity to 1 if we're in notification mode
                    // The notification animation will continue
                } else {
                    /** @type {HTMLElement} */ (element).style.opacity = '1';
                }
            } else {
                // Save main window position to temporary memory
                tempWindowPosition = {
                    left: element.style.left,
                    top: element.style.top
                };
                console.log(`${extensionName}: Saved temporary window position:`, tempWindowPosition);
            }

            // Note: Positions reset when window closes

            // Small delay to prevent click event after drag
            setTimeout(() => {
                handle.style.pointerEvents = '';
            }, 100);
        }
    });

    // Prevent click during drag
    handle.addEventListener('click', (e) => {
        if (Math.abs(e.clientX - offset.x) > 5 || Math.abs(e.clientY - offset.y) > 5) {
            e.stopPropagation();
        }
    });
}

// Function to handle regex trigger
function onMessageSent(messageId) {
    // Check if extension is enabled
    if (!extension_settings[extensionName].enabled) {
        return;
    }

    const message = chat[messageId];
    if (!message || !message.is_user) return;

    try {
        const regex = new RegExp(extension_settings[extensionName].regex_trigger);
        const match = message.mes.match(regex);

        if (match && match[1]) {
            const charName = match[1];
            console.log(`${extensionName}: Regex triggered for character: ${charName}`);
            openPrivateChatWindow(charName);
        }
    } catch (error) {
        console.error(`${extensionName}: Invalid regex in settings: ${extension_settings[extensionName].regex_trigger}`, error);
        console.warn(`Invalid regex for Private Chat extension. Please check your settings.`);
    }
}

// Slash command handler
function privateeChatSlashCommand(args, value) {
    // Check if extension is enabled
    if (!extension_settings[extensionName].enabled) {
        return `Private Chat extension is disabled. Please enable it in the extension settings.`;
    }

    const charName = value || args.charName;
    console.log(`${extensionName}: Slash command triggered for character: ${charName}`);
    if (charName) {
        openPrivateChatWindow(charName);
        return `Opening private chat with ${charName}`;
    } else {
        console.error(`${extensionName}: No character name provided for slash command.`);
        return 'Error: No character name provided';
    }
}

/**
 * Slash command handler for viewing character chat history
 * @param {Object} args - Command arguments
 * @param {string} value - Command value
 * @returns {string} Command result message
 */
function viewCharChatHistorySlashCommand(args, value) {
    // Check if extension is enabled
    if (!extension_settings[extensionName].enabled) {
        return `Private Chat extension is disabled. Please enable it in the extension settings.`;
    }

    const charName = value || args.name;
    console.log(`${extensionName}: View chat history command triggered for character: ${charName}`);

    if (charName) {
        // Open chat history viewer
        openChatHistoryViewer(charName);
        return `Opening chat history viewer for ${charName}`;
    } else {
        console.error(`${extensionName}: No character name provided for view command.`);
        return 'Error: No character name provided. Usage: /charchathistory name=CharacterName';
    }
}

/**
 * Opens a popup window to view character's chat history
 * @param {string} charName - The name of the character
 */
async function openChatHistoryViewer(charName) {
    try {
        console.log(`${extensionName}: Opening chat history viewer for: ${charName}`);

        // Load chat history from world book
        const chatHistory = await loadChatHistoryFromWorldBook(charName);

        // Get statistics
        const stats = /** @type {any} */ (window).ChatHistoryCodec.getChatHistoryStats(chatHistory);

        // Format for display
        const formattedHistory = /** @type {any} */ (window).ChatHistoryCodec.formatChatHistoryForDisplay(chatHistory);

        // Create popup content
        const popupContent = `
            <div class="chat-history-viewer">
                <div class="chat-history-header">
                    <h3>📖 ${charName} 的聊天记录</h3>
                    <div class="stats">
                        <span>总消息: ${stats.total}</span>
                        <span>用户: ${stats.userMessages}</span>
                        <span>角色: ${stats.botMessages}</span>
                        <span>压缩率: ${stats.compressionRatio}</span>
                    </div>
                </div>
                <div class="chat-history-content">
                    <textarea readonly class="chat-history-textarea">${formattedHistory}</textarea>
                </div>
                <div class="chat-history-footer">
                    <button class="menu_button" onclick="this.closest('.chat-history-viewer').parentElement.remove()">关闭</button>
                    <button class="menu_button" onclick="
                        const textarea = this.parentElement.previousElementSibling.querySelector('textarea');
                        navigator.clipboard.writeText(textarea.value).then(() => {
                            const originalText = this.textContent;
                            this.textContent = '已复制！';
                            this.style.backgroundColor = 'var(--SmartThemeCheckColor)';
                            setTimeout(() => {
                                this.textContent = originalText;
                                this.style.backgroundColor = '';
                            }, 2000);
                        }).catch(() => {
                            alert('复制失败，请手动选择文本复制');
                        });
                    ">复制</button>
                </div>
            </div>
        `;


        // Create popup element
        const popup = document.createElement('div');
        popup.className = 'chat-history-overlay';
        popup.innerHTML = popupContent;

        // Add to document
        document.body.appendChild(popup);

        console.log(`${extensionName}: Chat history viewer opened for ${charName}`);
    } catch (error) {
        console.error(`${extensionName}: Error opening chat history viewer:`, error);
        try {
            await executeSlashCommandsWithOptions(`/echo ❌ 无法打开 ${charName} 的聊天记录查看器`);
        } catch (echoError) {
            console.warn(`${extensionName}: Could not show error echo:`, echoError);
        }
    }
}

// Enum provider for available characters
const localEnumProviders = {
    /**
     * Get available characters for private chat autocomplete
     */
    availableCharacters: () => () => {
        const availableChars = extension_settings[extensionName].available_characters;
        const results = [];

        if (!availableChars || availableChars.trim() === '') {
            // If no specific characters are configured, return all loaded characters
            results.push(...characters.map(char => new SlashCommandEnumValue(
                char.name,
                `👥 ${char.name}`,
                enumTypes.name,
                enumIcons.character
            )));
        } else {
            // Return configured characters (both existing and NPCs)
            const configuredNames = availableChars.split(',').map(name => name.trim()).filter(name => name);
            configuredNames.forEach(name => {
                const char = findChar({ name });
                if (char) {
                    // Existing character with card
                    results.push(new SlashCommandEnumValue(
                        char.name,
                        `👥 ${char.name}`,
                        enumTypes.name,
                        enumIcons.character
                    ));
                } else {
                    // NPC without character card
                    results.push(new SlashCommandEnumValue(
                        name,
                        `🤖 ${name} (NPC)`,
                        enumTypes.name,
                        '❓'
                    ));
                }
            });
        }

        return results;
    }
};
jQuery(async () => {
    console.log(`${extensionName}: Starting extension initialization`);

    // Load the chat history codec module first
    try {
        const codecScript = document.createElement('script');
        codecScript.src = `/scripts/extensions/third-party/${extensionName}/chat-history-codec.js`;
        codecScript.onload = () => {
            console.log(`${extensionName}: Chat history codec module loaded successfully`);
        };
        codecScript.onerror = () => {
            console.error(`${extensionName}: Failed to load chat history codec module`);
        };
        document.head.appendChild(codecScript);

        // Wait a bit for the module to load
        await new Promise(resolve => setTimeout(resolve, 100));
    } catch (error) {
        console.error(`${extensionName}: Error loading chat history codec:`, error);
    }

    // Load settings
    extension_settings[extensionName] = Object.assign({}, defaultSettings, extension_settings[extensionName] || {});

    // Register settings
    const settingsHtml = await renderExtensionTemplateAsync(`third-party/${extensionName}`, 'settings');
    $('#extensions_settings').append(settingsHtml);

    // Initialize settings values in UI
    $('#private-chat-enabled').prop('checked', extension_settings[extensionName].enabled).on('change', function () {
        extension_settings[extensionName].enabled = $(this).prop('checked');
        saveSettingsDebounced();
    });

    $('#private-chat-regex').val(extension_settings[extensionName].regex_trigger).on('input', function () {
        extension_settings[extensionName].regex_trigger = $(this).val();
        saveSettingsDebounced();
    });

    $('#private-chat-summary-prompt').val(extension_settings[extensionName].summary_prompt).on('input', function () {
        extension_settings[extensionName].summary_prompt = $(this).val();
        saveSettingsDebounced();
    });

    $('#private-chat-available-chars').val(extension_settings[extensionName].available_characters).on('input', function () {
        extension_settings[extensionName].available_characters = $(this).val();
        saveSettingsDebounced();
    });

    $('#private-chat-post-summary-command').val(extension_settings[extensionName].post_summary_command).on('input', function () {
        extension_settings[extensionName].post_summary_command = $(this).val();
        saveSettingsDebounced();
    });

    $('#private-chat-response-delay').val(extension_settings[extensionName].response_delay).on('input', function () {
        extension_settings[extensionName].response_delay = parseInt(String($(this).val())) || 1500;
        saveSettingsDebounced();
    });

    // Register slash commands
    SlashCommandParser.addCommandObject(SlashCommand.fromProps({
        name: 'private_chat',
        aliases: ['pc'],
        callback: privateeChatSlashCommand,
        helpString: '(character_name) – opens a private floating chat window with the specified character',
        unnamedArgumentList: [
            new SlashCommandArgument('Name of the character to start a private chat with', [ARGUMENT_TYPE.STRING], true, false, null, [], localEnumProviders.availableCharacters()),
        ],
    }));

    // Register new slash command for viewing chat history
    SlashCommandParser.addCommandObject(SlashCommand.fromProps({
        name: 'charchathistory',
        aliases: ['cch'],
        callback: viewCharChatHistorySlashCommand,
        helpString: '(character_name) – opens a viewer to display the chat history for the specified character',
        unnamedArgumentList: [
            new SlashCommandArgument('Name of the character whose chat history to view', [ARGUMENT_TYPE.STRING], true, false, null, [], localEnumProviders.availableCharacters()),
        ],
    }));

    // Register event listener for regex trigger
    eventSource.on(event_types.MESSAGE_SENT, onMessageSent);

    console.log(`${extensionName}: extension loaded.`);

    // Temporary test for codec functionality (remove after testing)
    setTimeout(() => {
        if (/** @type {any} */ (window).ChatHistoryCodec) {
            console.log(`${extensionName}: Running codec test...`);

            // Test data with special characters
            const testData = [
                { name: "User", mes: "Test with [brackets] and {braces}", is_user: true },
                { name: "Bot", mes: "Response with \"quotes\" and symbols: <>", is_user: false }
            ];

            const codec = /** @type {any} */ (window).ChatHistoryCodec;
            const encoded = codec.encodeChatHistory(testData);
            const decoded = codec.decodeChatHistory(encoded);
            const isValid = JSON.stringify(testData) === JSON.stringify(decoded);

            console.log(`${extensionName}: Codec test result:`, isValid ? 'PASSED ✅' : 'FAILED ❌');
            console.log(`${extensionName}: Original:`, testData);
            console.log(`${extensionName}: Encoded:`, encoded);
            console.log(`${extensionName}: Decoded:`, decoded);
        } else {
            console.error(`${extensionName}: ChatHistoryCodec not available for testing`);
        }
    }, 2000);
});
