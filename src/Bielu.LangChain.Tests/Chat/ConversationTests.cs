using System.Text.Json;
using Bielu.LangChain.Web.Chat;
using Shouldly;

namespace Bielu.LangChain.Tests;

/// <summary>How the chat page turns the messages of the agent into lines.</summary>
public sealed class ConversationTests
{
    private static StreamedMessage Piece(string text) => new("ai", text);

    [Fact]
    public void Pieces_OfAnAnswer_ExtendOneEntry()
    {
        var conversation = new Conversation();
        conversation.AddUser("hi");

        conversation.Apply(Piece("Hel"));
        conversation.Apply(Piece("lo"));

        conversation.Entries.ShouldBe([new UserEntry("hi"), new AnswerEntry("Hello")]);
    }

    [Fact]
    public void ToolCall_AndItsResult_AreEntriesOfTheirOwn_AndTheNextAnswerStartsANewOne()
    {
        var conversation = new Conversation();
        conversation.AddUser("1 + 2?");
        var args = JsonSerializer.SerializeToElement(new { a = 1, b = 2 });

        conversation.Apply(new StreamedMessage("ai", "", [new StreamedToolCall("c1", "add", args)]));
        conversation.Apply(new StreamedMessage("tool", "3"));
        conversation.Apply(Piece("It is "));
        conversation.Apply(Piece("3."));

        conversation.Entries.ShouldBe([
            new UserEntry("1 + 2?"),
            new ToolCallEntry("add", """{"a":1,"b":2}"""),
            new ToolResultEntry("3"),
            new AnswerEntry("It is 3."),
        ]);
    }

    [Fact]
    public void Turns_AreTheQuestionsAndAnswers_WithoutToolLines()
    {
        var conversation = new Conversation();
        conversation.AddUser("1 + 2?");
        conversation.Apply(new StreamedMessage("ai", "", [new StreamedToolCall("c1", "add", JsonSerializer.SerializeToElement(new { a = 1, b = 2 }))]));
        conversation.Apply(new StreamedMessage("tool", "3"));
        conversation.Apply(Piece("3."));
        conversation.AddUser("and 4?");

        conversation.Turns.ShouldBe([new ChatTurn("user", "1 + 2?"), new ChatTurn("assistant", "3."), new ChatTurn("user", "and 4?")]);
    }
}
